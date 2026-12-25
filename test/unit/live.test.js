// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLive } from '../../src/chain/live.js';
import { createScanner } from '../../src/chain/logs.js';

/** @type {(seen: { target: Element, isIntersecting: boolean }[]) => void} */
let look;
let hidden = false;
let block = 0n;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      /** @param {any} callback */
      constructor(callback) {
        look = callback;
      }
      observe() {}
    },
  );
  hidden = false;
  block = 100n;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});
afterEach(() => vi.useRealTimers());

const EVERY = 1_000;
/** @param {Partial<Parameters<typeof createLive>[0]>} [more] */
function setup(more) {
  const getBlock = vi.fn(async () => ({ number: (block += 1n), timestamp: 5_000n }));
  const onPulse = vi.fn();
  const live = createLive({
    getBlock,
    onPulse,
    every: EVERY,
    slowest: 10_000,
    oldest: Infinity,
    ...more,
  });
  return { live, getBlock, onPulse };
}
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe('live', () => {
  it('reads after each new block, and paints only what changed', async () => {
    const { live } = setup();
    let value = 1n;
    const read = vi.fn(async () => ({ value }));
    const paint = vi.fn();
    live.show({ element: document.body, read, paint });
    await settle();
    expect(paint).toHaveBeenCalledTimes(1);
    await settle(EVERY);
    expect(read).toHaveBeenCalledTimes(2);
    expect(paint).toHaveBeenCalledTimes(1);
    value = 2n;
    await settle(EVERY);
    expect(paint).toHaveBeenLastCalledWith({ value: 2n });
  });

  it('does not read again without a new block', async () => {
    const getBlock = vi.fn(async () => ({ number: 7n, timestamp: 1n }));
    const { live } = setup({ getBlock });
    const read = vi.fn(async () => 1);
    live.show({ element: document.body, read, paint: vi.fn() });
    await settle(EVERY * 3);
    expect(getBlock).toHaveBeenCalledTimes(4);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('leaves out what is not on screen, until it comes back', async () => {
    const { live } = setup();
    const read = vi.fn(async () => 1);
    live.show({ element: document.body, read, paint: vi.fn() });
    await settle();
    look([{ target: document.body, isIntersecting: false }]);
    await settle(EVERY * 3);
    expect(read).toHaveBeenCalledTimes(1);
    look([{ target: document.body, isIntersecting: true }]);
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('asks for nothing in a hidden tab', async () => {
    const { live, getBlock } = setup();
    live.show({ element: document.body, read: async () => 1, paint: vi.fn() });
    await settle();
    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    getBlock.mockClear();
    await settle(EVERY * 20);
    expect(getBlock).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(getBlock).toHaveBeenCalledTimes(1);
  });

  it('waits longer after each failure, and says so', async () => {
    const getBlock = vi.fn(async () => {
      throw new Error('no answer');
    });
    const { live, onPulse } = setup({ getBlock });
    live.show({ element: document.body, read: async () => 1, paint: vi.fn() });
    await settle();
    expect(onPulse).toHaveBeenLastCalledWith({ failing: true, readAt: null, old: false });
    // 2, 4, 8, then never more than 10 seconds.
    await settle(14_000);
    expect(getBlock).toHaveBeenCalledTimes(4);
    await settle(20_000);
    expect(getBlock).toHaveBeenCalledTimes(6);
  });

  it('keeps old numbers when one read fails, and tells who never had any', async () => {
    const { live } = setup();
    let broken = false;
    const paint = vi.fn();
    const fail = vi.fn();
    const read = async () => {
      if (broken) throw new Error('no');
      return 1;
    };
    live.show({ element: document.body, read, paint, fail });
    await settle();
    broken = true;
    await settle(EVERY);
    expect(fail).not.toHaveBeenCalled();
    const other = vi.fn();
    live.show({ element: document.body, read, paint, fail: other });
    await settle();
    expect(other).toHaveBeenCalled();
  });

  it('throws away the answer for an earlier account', async () => {
    const { live } = setup();
    let account = 'first';
    const paint = vi.fn();
    const part = live.show({
      element: document.body,
      async read() {
        const mine = account;
        await new Promise((resolve) => setTimeout(resolve, mine === 'first' ? 500 : 10));
        return mine;
      },
      paint,
    });
    await settle(1);
    account = 'second';
    part.refresh();
    await settle(3_000);
    expect(paint.mock.calls.map(([value]) => value)).toEqual(['second']);
  });

  it('never passes off an old block as the present', async () => {
    const start = Date.now();
    let time = start - 20 * 60_000;
    const getBlock = async () => ({ number: 7n, timestamp: BigInt(Math.floor(time / 1000)) });
    const { live, onPulse } = setup({ getBlock, oldest: 300_000 });
    const paint = vi.fn();
    live.show({ element: document.body, read: async () => 1, paint });
    await settle();
    // It is shown, because there is nothing newer, together with its age.
    expect(paint).toHaveBeenCalledTimes(1);
    const { failing, old, readAt } = onPulse.mock.lastCall?.[0] ?? {};
    expect({ failing, old }).toEqual({ failing: true, old: true });
    expect(Math.abs(readAt - time)).toBeLessThan(1_000);
    time = start;
    await settle(EVERY);
    expect(onPulse).toHaveBeenLastCalledWith(expect.objectContaining({ failing: false }));
  });

  it('keeps the newer numbers when the network goes back in time', async () => {
    const at = BigInt(Math.floor(Date.now() / 1000));
    let answer = { number: 1_000n, timestamp: at };
    const { live, onPulse } = setup({ getBlock: async () => answer, oldest: 300_000 });
    const read = vi.fn(async () => answer.number);
    const paint = vi.fn();
    live.show({ element: document.body, read, paint });
    await settle();
    answer = { number: 10n, timestamp: at - 86_400n };
    await settle(EVERY * 3);
    expect(paint.mock.calls).toEqual([[1_000n]]);
    expect(live.now()).toBeGreaterThanOrEqual(Number(at));
    expect(onPulse).toHaveBeenLastCalledWith(expect.objectContaining({ failing: true, old: true }));
    // A node that is only a few blocks behind is no reason for a notice.
    answer = { number: 998n, timestamp: at - 1n };
    await settle(EVERY);
    expect(onPulse).toHaveBeenLastCalledWith(expect.objectContaining({ failing: false }));
  });

  it('goes by the clock of the chain', async () => {
    const { live } = setup();
    live.show({ element: document.body, read: async () => 1, paint: vi.fn() });
    await settle();
    expect(live.now()).toBe(5_000);
    expect(live.toLocal(5_060)).toBe(Date.now() + 60_000);
  });
});

describe('createScanner', () => {
  it('stays under the limit of the RPC, and asks only for what is new afterwards', async () => {
    let head = 145_824_550n + 20_000_000n;
    /** @type {any[]} */
    const asked = [];
    const client = /** @type {any} */ ({
      chain: { id: 4663 },
      getBlockNumber: async () => head,
      request: async (/** @type {any} */ { params }) => {
        asked.push(params[0]);
        return [];
      },
    });
    const scan = createScanner({ address: `0x${'1'.repeat(40)}`, abi: [], topics: [] });
    expect(await scan(client)).toEqual([]);
    expect(asked).toHaveLength(3);
    for (const { fromBlock, toBlock } of asked.slice(0, 2)) {
      expect(BigInt(toBlock) - BigInt(fromBlock)).toBeLessThan(10_000_000n);
    }
    expect(asked[2].toBlock).toBe('latest');
    asked.length = 0;
    head += 50n;
    await scan(client);
    expect(asked).toHaveLength(1);
    expect(BigInt(asked[0].fromBlock)).toBeGreaterThan(head - 1_000n);
  });

  it('finds nothing where nothing is deployed', async () => {
    const scan = createScanner({ address: [], abi: [], topics: [] });
    expect(await scan(/** @type {any} */ ({ chain: { id: 46630 } }))).toEqual([]);
  });
});
