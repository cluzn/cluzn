import { describe, expect, it } from 'vitest';
import { collateralLimit, coverageFor } from '../../src/domain/loan.js';
import { byUrgency, hasNothing, nextAction } from '../../src/domain/next-action.js';
import { largestLine, seatConditions, whyClosed, whyNotAgent } from '../../src/domain/ways.js';
import { realisedYield } from '../../src/domain/yield.js';

const USDG = 1_000_000n;
const terms = { feeBps: 200, term: 2_592_000, left: 100n * USDG, coverage: 0n, paused: false };
/** @param {Partial<typeof terms>} [change] @param {object} [more] */
const facts = (change = {}, more = {}) => ({
  terms: { ...terms, ...change },
  pool: { paused: false, maxLine: 25n * USDG },
  maxStarter: 10n * USDG,
  seatSize: 10n ** 24n,
  seatLine: 25n * USDG,
  minRepaid: 3,
  assets: 1,
  renews: '3 days',
  ...more,
});
const good = {
  active: true,
  blocked: false,
  repaid: 3,
  defaults: 0,
  starter: false,
  seat: false,
};

describe('the four ways', () => {
  it('say why nobody can use them', () => {
    expect(whyClosed('starter', facts())).toMatch(/has not set aside any USDG/);
    expect(whyClosed('starter', facts({ coverage: USDG }))).toMatch(/only 1.00 USDG left/);
    expect(whyClosed('seat', facts({ coverage: 25n * USDG }))).toMatch(/not enough for a line/);
    expect(whyClosed('collateral', facts({}, { assets: 0 }))).toMatch(/No token/);
    expect(whyClosed('invite', facts({ paused: true }))).toMatch(/paused/);
    expect(whyClosed('invite', facts({}, { pool: { paused: true, maxLine: USDG } }))).toMatch(
      /paused/,
    );
    expect(whyClosed('invite', facts({ left: 0n }))).toBe(
      'All lines of this week are taken. New ones open in 3 days.',
    );
  });

  it('are open when nothing is in the way, a sponsor needs no coverage from us', () => {
    expect(whyClosed('invite', facts())).toBeNull();
    for (const way of /** @type {const} */ (['starter', 'seat', 'collateral'])) {
      expect(whyClosed(way, facts({ coverage: 500n * USDG }))).toBeNull();
    }
  });

  it('never offer a line that the contracts would refuse', () => {
    expect(largestLine('invite', facts())).toBe(25n * USDG);
    expect(largestLine('invite', facts({ left: 7n * USDG }))).toBe(7n * USDG);
    expect(largestLine('starter', facts({ coverage: 500n * USDG }))).toBe(10n * USDG);
    const some = largestLine('starter', facts({ coverage: 5n * USDG }));
    expect(coverageFor(some, 200)).toBeLessThanOrEqual(5n * USDG);
    expect(largestLine('seat', facts({ coverage: 25n * USDG }))).toBe(0n);
    expect(largestLine('seat', facts({ coverage: 26n * USDG }))).toBe(25n * USDG);
  });

  it('look at the agent as well', () => {
    expect(whyNotAgent('invite', good)).toBeNull();
    expect(whyNotAgent('invite', { ...good, blocked: true })).toMatch(/blocked/);
    expect(whyNotAgent('seat', { ...good, active: false })).toMatch(/switched off/);
    expect(whyNotAgent('starter', { ...good, defaults: 1 })).toMatch(/did not repay/);
    expect(whyNotAgent('starter', { ...good, starter: true })).toMatch(/already/);
    expect(whyNotAgent('invite', { ...good, defaults: 1, starter: true })).toBeNull();
  });

  it('list what a seat asks for', () => {
    const met = (/** @type {any} */ agent, /** @type {bigint | null} */ clzn) =>
      seatConditions(agent, facts(), clzn).map((condition) => condition.met);
    expect(met(good, 10n ** 24n)).toEqual([true, true, true, true]);
    expect(met({ ...good, repaid: 2, defaults: 1, seat: true }, null)).toEqual(
      Array(4).fill(false),
    );
  });

  it('count collateral like the contract', () => {
    // 0.1 of a token at 200 USD, half of it, minus the room for a fee of 2%.
    const position = {
      amount: 10n ** 17n,
      decimals: 18,
      price: { answer: 200n * 10n ** 8n, decimals: 8 },
      ltvBps: 5_000,
      feeBps: 200,
    };
    const limit = collateralLimit(position);
    expect(limit).toBe(9_803_921n);
    expect(coverageFor(limit, 200)).toBeLessThanOrEqual(10n * USDG);
  });
});

describe('the next step', () => {
  const nothing = { lent: 0n, staked: 0n, rewards: 0n, refund: 0n, agents: [], lines: [] };
  const line = {
    id: 4n,
    state: 'open',
    debt: 5n * USDG,
    limit: 20n * USDG,
    mine: true,
    agentName: 'Atlas',
  };
  const agent = { id: 1n, name: 'Atlas', asked: false, borrowing: true, signs: true };

  it('is about what costs money first', () => {
    const all = {
      ...nothing,
      rewards: USDG,
      refund: USDG,
      agents: [{ ...agent, asked: true }],
      lines: ['open', 'dueSoon', 'grace', 'late'].map((state) => ({ ...line, state })),
    };
    /** @type {string[]} */
    const titles = [];
    /** @param {Partial<typeof all>} change */
    const then = (change) => {
      titles.push(nextAction(all)?.title ?? 'nothing');
      Object.assign(all, change);
    };
    then({ lines: all.lines.slice(0, 3) });
    then({ lines: all.lines.slice(0, 2) });
    then({ lines: all.lines.slice(0, 1) });
    then({ agents: [agent] });
    then({ refund: 0n });
    then({ rewards: 0n });
    then({ lines: [], agents: [{ ...agent, borrowing: false }] });
    then({ agents: [] });
    then({});
    expect(titles).toEqual([
      'Repay 5.00 USDG for Atlas',
      'Repay 5.00 USDG for Atlas',
      '5.00 USDG are due soon for Atlas',
      'Atlas wants this wallet to sign for it',
      '1.00 USDG are waiting for you',
      'You can claim 1.00 USDG',
      'Atlas can draw up to 20.00 USDG',
      'Atlas has no line yet',
      'nothing',
    ]);
  });

  it('is not about the loans of others', () => {
    const lines = [{ ...line, state: 'late', mine: false }];
    expect(nextAction({ ...nothing, lines })).toBeNull();
    expect(hasNothing({ ...nothing, lines }, 0)).toBe(false);
    expect(hasNothing(nothing, 0)).toBe(true);
    expect(hasNothing(nothing, 60)).toBe(false);
  });

  it('lists what is due first at the top', () => {
    const lines = [
      { id: 1n, state: 'closed', dueAt: 1 },
      { id: 2n, state: 'open', dueAt: 1 },
      { id: 3n, state: 'drawn', dueAt: 9 },
      { id: 4n, state: 'late', dueAt: 2 },
      { id: 5n, state: 'open', dueAt: 0 },
    ];
    expect([...lines].sort(byUrgency).map(({ id }) => id)).toEqual([4n, 3n, 5n, 2n, 1n]);
  });
});

describe('the realised yield', () => {
  /** @param {number} count */
  const days = (count) =>
    Array.from({ length: count }, (_, i) => ({
      day: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
      sharePrice: String(1_000_000 + i * 100),
    }));
  it('is not shown before there are 14 days', () => {
    expect(realisedYield([])).toBeNull();
    expect(realisedYield(days(14))).toBeNull();
    expect(realisedYield(days(15))).toEqual({
      percent: 140_000n,
      days: 14,
      from: '2027-01-01',
      to: '2027-01-15',
    });
  });
});
