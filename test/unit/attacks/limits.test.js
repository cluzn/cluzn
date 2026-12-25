// Asking more often than allowed, with every trick to not be counted.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashIp } from '../../../server/client-ip.js';
import { HttpError } from '../../../server/errors.js';
import { LIMITS, createLimiter } from '../../../server/limits.js';

afterEach(() => vi.restoreAllMocks());

/** A counter like the one in the database. */
function counter() {
  /** @type {Map<string, number>} */
  const counts = new Map();
  return vi.fn(async (/** @type {any} */ _strings, /** @type {any[]} */ ...[bucket]) => {
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    return [{ count: counts.get(bucket), wait: 60 }];
  });
}
/** @param {() => Promise<unknown>} work @param {number} times how many got through */
async function through(work, times) {
  const results = await Promise.allSettled(Array.from({ length: times }, work));
  for (const result of results) {
    if (result.status === 'rejected') expect(result.reason).toMatchObject({ status: 429 });
  }
  return results.filter(({ status }) => status === 'fulfilled').length;
}

describe('a visitor who changes addresses', () => {
  it('counts as one inside of an IPv6 connection', async () => {
    const limit = createLimiter({ sql: counter(), random: () => 1 });
    let i = 0;
    const ask = () => {
      i += 1;
      const ipHash = hashIp('secret', `2001:db8:1:2:${i.toString(16)}::${i.toString(16)}`);
      return limit('auth', { ipHash });
    };
    expect(await through(ask, 100)).toBe(LIMITS.auth.perIp);
  });

  it('is still one user when signed in', async () => {
    const limit = createLimiter({ sql: counter(), random: () => 1 });
    let i = 0;
    const ask = () => limit('write', { ipHash: `connection ${(i += 1)}`, userId: 'same' });
    expect(await through(ask, 100)).toBe(LIMITS.write.perUser);
  });
});

describe('while the database is away', () => {
  const asleep = async () => {
    throw new HttpError(503, 'database_unavailable', 'asleep');
  };

  it('nobody reads or calls functions without a limit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let now = 0;
    const limit = createLimiter({ sql: asleep, clock: () => now });
    expect(await through(() => limit('read', { ipHash: 'a' }), 300)).toBe(LIMITS.read.perIp);
    expect(await through(() => limit('tools', { ipHash: 'a' }), 300)).toBe(LIMITS.tools.perIp);
    // Others are not held up by that, and a new minute is a new window.
    expect(await through(() => limit('read', { ipHash: 'b' }), 10)).toBe(10);
    now = 61_000;
    expect(await through(() => limit('read', { ipHash: 'a' }), 10)).toBe(10);
  });

  it('a flood of addresses does not fill the memory', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const limit = createLimiter({ sql: asleep, clock: () => 0 });
    for (let i = 0; i < LIMITS.read.perIp; i += 1) await limit('read', { ipHash: 'first' });
    await expect(limit('read', { ipHash: 'first' })).rejects.toMatchObject({ status: 429 });
    for (let i = 0; i < 10_000; i += 1) await limit('read', { ipHash: `other ${i}` });
    // The oldest was forgotten to make room, which is the price for a memory that ends.
    await expect(limit('read', { ipHash: 'first' })).resolves.toBeUndefined();
  });
});
