import { describe, expect, it } from 'vitest';
import { underwrite } from '../../src/domain/underwrite.js';

const usd = (/** @type {number} */ value) => BigInt(value) * 1_000_000n;
const terms = {
  feeBps: 200,
  term: 30 * 86_400,
  left: usd(1_000),
  coverage: usd(500),
  paused: false,
};
const agent = { active: true, blocked: false, defaults: 0, repaid: 3, starter: false, seat: false };
/** @param {any} [change] */
const rank = (change = {}) =>
  underwrite({
    amount: usd(5),
    ways: /** @type {any} */ ({
      starter: terms,
      invite: terms,
      seat: terms,
      collateral: terms,
      maxStarter: usd(10),
      seatSize: 10n ** 24n,
      seatLine: usd(25),
      minRepaid: 3,
      ...change.ways,
    }),
    pool: {
      paused: false,
      maxLine: usd(25),
      idle: usd(1_000),
      principal: 0n,
      maxUtilizationBps: 8_000,
      ...change.pool,
    },
    assets: change.assets ?? 1,
    agent: /** @type {any} */ ('agent' in change ? change.agent : agent),
    collateral: change.collateral ?? null,
    ...(change.amount && { amount: change.amount }),
  });
const missed = (/** @type {any} */ list, /** @type {string} */ way) =>
  list
    .find((/** @type {any} */ item) => item.way === way)
    .checks.filter((/** @type {any} */ item) => !item.passed)
    .map((/** @type {any} */ item) => item.rule);

describe('ranking the four ways', () => {
  it('puts the easiest first when all are open, with the same money for each', () => {
    const list = rank();
    expect(list.map(({ way, available }) => [way, available])).toEqual([
      ['starter', true],
      ['invite', true],
      ['collateral', true],
      ['seat', true],
    ]);
    expect(list[0]).toMatchObject({ fee: 100_000n, repay: 5_100_000n, backing: 5_100_000n });
    // A seat always opens its whole line.
    expect(list[3].backing).toBe(25_500_000n);
  });

  it('names every rule that is missed, and puts that way behind', () => {
    const list = rank({ agent: { ...agent, defaults: 1, repaid: 0 }, assets: 0 });
    expect(list[0].way).toBe('invite');
    expect(missed(list, 'invite')).toEqual([]);
    expect(missed(list, 'starter')).toEqual(['Defaults of the agent']);
    expect(missed(list, 'seat')).toEqual(['Counted loans of the agent', 'Defaults of the agent']);
    expect(missed(list, 'collateral')).toEqual(['Tokens accepted as collateral']);
  });

  it('opens nothing from an empty or paused pool, or for a blocked agent', () => {
    for (const change of [
      { pool: { idle: 0n } },
      { pool: { paused: true } },
      { agent: { ...agent, blocked: true } },
      { amount: usd(26) },
    ]) {
      expect(rank(change).some(({ available }) => available)).toBe(false);
    }
  });

  it('asks a collateral for its price and its worth', () => {
    const collateral = { symbol: 'WETH', usable: false, limit: usd(4) };
    expect(missed(rank({ collateral }), 'collateral')).toEqual([
      'The price of WETH can be used',
      'Line that this much WETH backs',
    ]);
  });

  it('keeps the rules about an agent out when the question names none', () => {
    const rules = rank({ agent: null }).flatMap(({ checks }) => checks.map(({ rule }) => rule));
    expect(rules.some((rule) => rule.includes('agent'))).toBe(false);
  });
});
