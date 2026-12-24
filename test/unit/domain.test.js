import { describe, expect, it } from 'vitest';
import { quoteMinutes } from '../../src/domain/compute.js';
import {
  coverageFor,
  DEFAULT_TERMS,
  drawable,
  feeFor,
  GRACE,
  limitFor,
  lineState,
  quoteLoan,
} from '../../src/domain/loan.js';
import {
  EMPTY_RECORD,
  recordDefault,
  recordRepayment,
  scoreOf,
  scoreParts,
} from '../../src/domain/score.js';

const DAY = 86_400;

// Every expected value below was worked out by hand from the contracts, not copied from the output.
describe('cost of a loan', () => {
  it.each([
    // amount, basis points, fee
    [5_000_000n, 200, 100_000n], // 2% of 5.00 is 0.10
    [500_000_000n, 200, 10_000_000n],
    [1n, 200, 1n], // 0.02 of a unit becomes 1
    [50n, 200, 1n], // exactly 1, nothing to round
    [51n, 200, 2n], // 1.02 becomes 2
    [1_234_567n, 200, 24_692n], // 24,691.34 becomes 24,692
    [1_000_001n, 250, 25_001n], // 25,000.025 becomes 25,001
    [5_000_000n, 0, 0n],
  ])('%s at %s bps costs %s', (amount, bps, fee) => {
    expect(feeFor(amount, bps)).toBe(fee);
    expect(coverageFor(amount, bps)).toBe(amount + fee);
  });

  it('adds up and knows both dates', () => {
    expect(quoteLoan({ ...DEFAULT_TERMS, amount: 25_000_000n, drawnAt: 1_000_000 })).toEqual({
      receive: 25_000_000n,
      fee: 500_000n,
      repay: 25_500_000n,
      dueAt: 1_000_000 + 2_592_000,
      defaultAt: 1_000_000 + 2_592_000 + 259_200,
    });
  });

  it('refuses a loan of nothing, like the pool', () => {
    expect(() => quoteLoan({ ...DEFAULT_TERMS, amount: 0n, drawnAt: 0 })).toThrow(RangeError);
  });
});

describe('cost of GPU minutes', () => {
  it.each([
    [2_000_000n, 600, 0, 20_000_000n], // 10 hours at 2.00
    [2_000_000n, 600, 300, 20_600_000n], // and 3% more for 90 days
    [2_000_000n, 600, 600, 21_200_000n],
    [1_000_000n, 61, 0, 1_016_667n], // 1,016,666.67 is rounded up
  ])('%s per hour, %s minutes, %s bps extra: %s', (price, minutes, premium, cost) => {
    expect(quoteMinutes(price, minutes, premium)).toBe(cost);
  });
});

describe('score', () => {
  const loan = { principal: 10_000_000n, heldFor: 10 * DAY, onTime: true };
  /** @param {number} times */
  const repaid = (times, change = {}) => {
    let record = EMPTY_RECORD;
    for (let i = 0; i < times; i += 1) record = recordRepayment(record, { ...loan, ...change });
    return record;
  };

  it('counts loans, dollars and the streak', () => {
    expect(scoreOf(EMPTY_RECORD)).toBe(0);
    expect(scoreOf(repaid(1))).toBe(60); // 20 + 10 + 30
    expect(scoreOf(repaid(3))).toBe(180);
  });

  it('stops each rule at its most', () => {
    // 10 loans: 200 + 100 + 300. 20 loans: 400 + 200 + 300. 30 loans: 400 + 300 + 300.
    expect([10, 20, 30, 50].map((times) => scoreOf(repaid(times)))).toEqual([600, 900, 1000, 1000]);
  });

  it('ends the streak and takes 25 for a late loan, which still counts', () => {
    const late = recordRepayment(repaid(2), { ...loan, onTime: false });
    expect(scoreParts(late)).toMatchObject({ loans: 60, dollars: 30, streak: 0, late: 25 });
    expect(scoreOf(late)).toBe(65);
  });

  it('never goes below zero', () => {
    // Too small to count, so only the 25 points are taken.
    const late = recordRepayment(EMPTY_RECORD, { ...loan, principal: 999_999n, onTime: false });
    expect(late).toMatchObject({ repaid: 0, volume: 0n, late: 1 });
    expect(scoreOf(late)).toBe(0);
  });

  it('halves for every default and rounds down', () => {
    // 5 loans of 5: 100 + 25 + 0 once the streak is gone. Half of 125 is 62, half of that 31.
    const once = recordDefault(repaid(5, { principal: 5_000_000n }));
    expect(scoreOf(once)).toBe(62);
    expect(scoreOf(recordDefault(once))).toBe(31);
    const many = { ...repaid(50), defaults: 40 };
    expect(scoreOf(many)).toBe(0); // 1000 >> 10
  });

  it('ignores loans under 1 USDG or a day, without ending the streak', () => {
    for (const small of [{ principal: 999_999n }, { heldFor: DAY - 1 }]) {
      const after = recordRepayment(repaid(2), { ...loan, ...small });
      expect(after).toEqual(repaid(2));
    }
    expect(
      recordRepayment(EMPTY_RECORD, { ...loan, principal: 1_000_000n, heldFor: DAY }).repaid,
    ).toBe(1);
  });

  it('counts whole dollars only', () => {
    expect(scoreParts(repaid(3, { principal: 1_500_000n })).dollars).toBe(4);
  });
});

describe('limitFor', () => {
  it('is the largest line that fits, never one unit more', () => {
    for (const coverage of [0n, 1n, 51n, 10_200_000n, 10_199_999n, 500_000_000n]) {
      const limit = limitFor(coverage, 200);
      expect(coverageFor(limit, 200)).toBeLessThanOrEqual(coverage);
      expect(coverageFor(limit + 1n, 200)).toBeGreaterThan(coverage);
    }
  });
});

describe('drawable', () => {
  const pool = { limit: 25n, idle: 100n, principal: 0n, maxUtilizationBps: 8_500 };
  it.each([
    [{}, 25n],
    [{ limit: 500n }, 85n],
    [{ limit: 500n, idle: 40n, principal: 60n }, 25n],
    [{ idle: 10n, principal: 90n }, 0n],
    [{ idle: 0n }, 0n],
  ])('%o', (change, most) => expect(drawable({ ...pool, ...change })).toBe(most));
});

describe('lineState', () => {
  const dueAt = 1_000_000;
  const at = (/** @type {number} */ now) => lineState({ status: 'drawn', dueAt }, now);
  it('changes in the same second as the contract', () => {
    expect(at(dueAt - 4 * 86_400)).toBe('drawn');
    expect(at(dueAt - 3 * 86_400)).toBe('dueSoon');
    expect(at(dueAt)).toBe('dueSoon');
    expect(at(dueAt + 1)).toBe('grace');
    expect(at(dueAt + GRACE)).toBe('grace');
    expect(at(dueAt + GRACE + 1)).toBe('late');
  });
  it('has no due date without a loan', () => {
    expect(lineState({ status: 'open', dueAt: 0 }, dueAt)).toBe('open');
    expect(lineState({ status: 'closed', dueAt: 5 }, dueAt)).toBe('closed');
    expect(() => lineState({ status: 'none', dueAt: 0 }, 1)).toThrow();
  });
});
