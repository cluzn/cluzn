import { BaseError, InvalidParamsRpcError, LimitExceededRpcError, TimeoutError } from 'viem';
import { robinhood } from 'viem/chains';
import { describe, expect, it, vi } from 'vitest';
import { SAVE } from '../../worker/indexer/config.js';
import { createDecoder } from '../../worker/indexer/events.js';
import { createIndexer } from '../../worker/indexer/indexer.js';
import { ChainMoved, createSource, wantsLess } from '../../worker/indexer/source.js';
import { compareAgent, compareLine } from '../../worker/indexer/verify.js';

const DAY = '2026-12-25T';
const ME = `0x${'Ab'.repeat(20)}`;

/** A chain of blocks whose hash is their number, and a database that only counts. */
function place() {
  let head = 1_000n;
  let time = Date.parse(`${DAY}10:00:00Z`);
  /** @type {bigint[]} */
  const happened = [];
  const block = vi.fn(async (/** @type {bigint} */ number) => ({
    block: number,
    hash: `h${number}`,
    time: new Date(time).toISOString(),
  }));
  const source = {
    head: async () => head,
    block,
    read: async (/** @type {bigint} */ from, /** @type {bigint} */ to) => ({
      events: happened.filter((at) => at >= from && at <= to).map((at) => ({ block: at })),
      position: { block: to, hash: `h${to}` },
    }),
  };
  const store = {
    position: vi.fn(async () => /** @type {any} */ (null)),
    write: vi.fn(async () => {}),
    blocksBelow: vi.fn(async () => []),
    addDay: vi.fn(async () => {}),
  };
  const indexer = createIndexer({
    source: /** @type {any} */ (source),
    store: /** @type {any} */ (store),
    first: 900n,
    readPool: async () => /** @type {any} */ ({ totalAssets: 1n }),
    safe: 10n,
    now: () => time,
    say: () => {},
  });
  const calls = () => Object.values(store).reduce((sum, { mock }) => sum + mock.calls.length, 0);
  return {
    indexer,
    store,
    calls,
    happened,
    /** @param {number} ms @param {bigint} blocks */
    pass(ms, blocks) {
      time += ms;
      head += blocks;
    },
  };
}

describe('the round of the indexer', () => {
  it('leaves the database alone while nothing happens', async () => {
    const { indexer, store, calls, pass, happened } = place();
    await indexer.poll();
    expect(store.write).toHaveBeenCalledWith(
      expect.objectContaining({
        expected: null,
        next: { block: 990n, hash: 'h990' },
        head: 1_000n,
      }),
    );
    const before = calls();
    for (let i = 0; i < 179; i += 1) {
      pass(10_000, 80n);
      await indexer.poll();
    }
    expect(calls()).toBe(before);

    pass(10_000, 80n);
    await indexer.poll();
    expect(SAVE).toBe(180 * 10_000);
    expect(calls()).toBe(before + 1);

    happened.push(15_460n);
    pass(10_000, 80n);
    await indexer.poll();
    expect(store.write).toHaveBeenLastCalledWith(
      expect.objectContaining({ events: [{ block: 15_460n }] }),
    );
    expect(calls()).toBe(before + 2);
  });

  it('writes the numbers of the pool once a day', async () => {
    const { indexer, store, pass } = place();
    await indexer.poll();
    pass(10_000, 80n);
    await indexer.poll();
    expect(store.addDay.mock.calls).toEqual([['2026-12-25', { totalAssets: 1n }]]);
    pass(14 * 3_600_000, 80n);
    await indexer.poll();
    expect(store.addDay).toHaveBeenLastCalledWith('2026-12-26', { totalAssets: 1n });
  });

  it('waits when a node knows less than the last one', async () => {
    const { indexer, calls, pass } = place();
    await indexer.poll();
    const before = calls();
    pass(10_000, -50n);
    await indexer.poll();
    expect(calls()).toBe(before);
  });
});

describe('reading blocks', () => {
  it('knows a refusal of many blocks from a busy node', () => {
    const cause = new Error('query spans 296217 blocks, but only 100000 are allowed');
    expect(wantsLess(new InvalidParamsRpcError(cause))).toBe(true);
    expect(wantsLess(new LimitExceededRpcError(new Error('more than 10000 results')))).toBe(true);
    expect(wantsLess(new TimeoutError({ body: {}, url: 'http://x' }))).toBe(true);
    expect(wantsLess(new LimitExceededRpcError(new Error('rate limit reached')))).toBe(false);
    expect(wantsLess(new BaseError('no network'))).toBe(false);
    expect(wantsLess(new Error('something else'))).toBe(false);
  });

  it('gives nothing back when a block was replaced meanwhile', async () => {
    let answers = 0;
    const client = {
      getBlock: async () => {
        answers += 1;
        return { hash: `0x${answers}`, timestamp: 1n };
      },
      getLogs: async () => [],
    };
    const decoder = createDecoder(robinhood.id);
    const source = createSource({ client: /** @type {any} */ (client), decoder });
    await expect(source.read(1n, 5n)).rejects.toThrow(ChainMoved);
  });

  it('refuses events of contracts that are not ours', () => {
    const log = /** @type {any} */ ({ address: ME, topics: [], data: '0x' });
    expect(() => createDecoder(robinhood.id).decode(log)).toThrow('not ours');
  });
});

describe('the comparison with the contracts', () => {
  const agent = {
    owner: ME,
    wallet: ME,
    name: 'A\0',
    metadataURI: '',
    active: true,
    blocked: false,
    createdAt: 1_700_000_000n,
  };
  const record = { repaid: 0, late: 0, defaults: 0, streak: 0, volume: 0n };
  const row = {
    agent_id: '4',
    owner: ME.toLowerCase(),
    wallet: ME.toLowerCase(),
    name: 'A\uFFFD',
    metadata_uri: '',
    active: true,
    blocked: false,
    created_at: new Date(1_700_000_000_000),
    score: null,
  };

  it('finds nothing where nothing differs, and names what does', () => {
    expect(compareAgent(row, { agent, record, scoreOf: 0n })).toEqual([]);
    expect(
      compareAgent(
        { ...row, blocked: true },
        { agent, record: { ...record, late: 1 }, scoreOf: 0n },
      ),
    ).toEqual([
      'Agent 4, blocked: we have true, the contract false',
      'Agent 4, late: we have 0, the contract 1',
    ]);
    const line = { agentId: 4n, backer: ME, status: 1, limit: 5n, feeBps: 200, term: 9 };
    const money = { principal: 0n, fee: 0n, drawn: 0n, drawnAt: 0n, dueAt: 0n };
    const ours = {
      line_id: '7',
      agent_id: '4',
      backer: ME.toLowerCase(),
      status: 'drawn',
      limit_amount: '5',
      fee_bps: 200,
      term_seconds: '9',
      principal: '0',
      fee: '0',
      drawn: '0',
      drawn_at: null,
      due_at: null,
    };
    expect(compareLine(ours, { ...line, ...money })).toEqual([
      'Line 7, status: we have drawn, the contract open',
    ]);
  });
});
