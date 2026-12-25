// The small rules of the GPU desk that need neither a chain nor a page.
import { describe, expect, it } from 'vitest';
import {
  SETTLE_WINDOW,
  formatMinutes,
  mostFor,
  priceRange,
  refundOf,
  runningTime,
} from '../../src/domain/compute.js';
import { readHistory } from '../../src/pages/compute/history.js';
import { shareDots } from '../../src/pages/compute/minutes-meter.js';
import { readWhole } from '../../src/pages/compute/whole.js';

describe('money', () => {
  it('lets a buyer pay at most 1% more', () => {
    for (const cost of [1n, 99n, 100n, 12_345_678n]) {
      expect((mostFor(cost) - cost) * 100n).toBeLessThanOrEqual(cost);
      expect(mostFor(cost)).toBeGreaterThanOrEqual(cost);
    }
  });
  it('rounds the fee of a refund like the contract', () => {
    expect(refundOf({ paid: 1_000_000n, released: 0n }, 200)).toEqual({
      back: 980_000n,
      fee: 20_000n,
    });
    expect(refundOf({ paid: 49n, released: 0n }, 200)).toEqual({ back: 49n, fee: 0n });
  });
  it('keeps a price step within a quarter', () => {
    expect(priceRange(500_000n)).toEqual({ least: 375_000n, most: 625_000n });
    expect(priceRange(3n)).toEqual({ least: 3n, most: 3n });
  });
});

describe('time', () => {
  it('ends with the minutes, and gives them back a day after that', () => {
    const job = { startedAt: 1_000, minutesHeld: 2 };
    expect(runningTime(job, 1_119)).toEqual({ endsAt: 1_120, isOver: false, canTakeBack: false });
    expect(runningTime(job, 1_120)).toMatchObject({ isOver: true, canTakeBack: false });
    expect(runningTime(job, 1_120 + SETTLE_WINDOW).canTakeBack).toBe(false);
    expect(runningTime(job, 1_121 + SETTLE_WINDOW).canTakeBack).toBe(true);
  });
  it('is said in hours and minutes', () => {
    expect([0, 1, 60, 61, 125, 60_000].map(formatMinutes)).toEqual([
      '0 minutes',
      '1 minute',
      '1 hour',
      '1 hour 1 minute',
      '2 hours 5 minutes',
      '1,000 hours',
    ]);
  });
});

describe('what is typed', () => {
  it('has to be a whole number within its limits', () => {
    const read = (/** @type {string} */ text) => readWhole(text, { most: 720, unit: 'hours' });
    expect(read('')).toEqual({ value: null, error: null });
    expect(read(' 720 ')).toEqual({ value: 720, error: null });
    for (const text of ['0', '721', '1.5', '-1', '1e2', 'x']) {
      expect(read(text), text).toEqual({ value: null, error: 'Enter whole hours from 1 to 720.' });
    }
  });
});

describe('the dots of an order', () => {
  const dots = (/** @type {number} */ used, /** @type {number} */ held, total = 1_000) =>
    shareDots({ total, used, held, left: total - used - held }, 40);
  it('are always all of them, and hide nothing', () => {
    for (let used = 0; used <= 1_000; used += 37) {
      for (let held = 0; held <= 1_000 - used; held += 41) {
        const shares = dots(used, held);
        expect(shares.used + shares.held + shares.left).toBe(40);
        expect([shares.used > 0, shares.held > 0, shares.left > 0]).toEqual([
          used > 0,
          held > 0,
          used + held < 1_000,
        ]);
      }
    }
  });
});

describe('the price history', () => {
  it('leaves out what is incomplete', () => {
    const history = readHistory({
      days: [
        { id: '1', day: '2026-12-01', pricePerHour: '500000' },
        { id: '1', day: '2026-12-03', pricePerHour: '510000' },
        { id: '1', day: 'yesterday', pricePerHour: '1' },
        { id: '2', day: '2026-12-03', pricePerHour: '-1' },
        {},
      ],
    });
    expect(history.get(1n)?.map(({ value }) => value)).toEqual([500_000n, 510_000n]);
    expect(history.has(2n)).toBe(false);
    for (const answer of [null, {}, { days: 'x' }]) expect(readHistory(answer).size).toBe(0);
  });
});
