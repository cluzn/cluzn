// The indexer with the chain in memory and a database of its own, for the tests of it.
import { createPublicClient, custom } from 'viem';
import { robinhood } from 'viem/chains';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { migrate } from '../../db/migrate.js';
import { ROLES } from '../../scripts/contracts/roles.js';
import { createChainReader } from '../../server/chain.js';
import { compile, createDb } from '../../server/db.js';
import { createDecoder } from '../../worker/indexer/events.js';
import { createIndexer } from '../../worker/indexer/indexer.js';
import { rebuild } from '../../worker/indexer/rebuild.js';
import { createSource } from '../../worker/indexer/source.js';
import { createStore } from '../../worker/indexer/store.js';
import { verify } from '../../worker/indexer/verify.js';
import { connect, createTestDatabase } from '../db/setup.js';
import { startLocalChain, usd } from './local.js';

export const MOST = 2n ** 255n;
const TABLES = {
  chain_events: 'block_number, log_index',
  agents: 'agent_id',
  lines: 'line_id',
  repayments: 'tx_hash, log_index',
  scores: 'agent_id',
  gpu_models: 'gpu_id',
  gpu_price_history: 'gpu_id, block_number',
  compute_orders: 'order_id',
  compute_jobs: 'job_id',
};

/** Prepares everything around the tests of one `describe`. */
export function indexerPlace() {
  /** @type {import('./local.js').LocalChain} */
  let chain;
  /** @type {Awaited<ReturnType<typeof createTestDatabase>>} */
  let place;
  /** @type {Awaited<ReturnType<typeof connect>>} */
  let owner;
  /** The database as the worker uses it. A new connection for each transaction takes seconds, so most
   * tests keep one open instead, with the same rights. @type {import('../../server/db.js').Db} */
  let real;
  /** @type {Awaited<ReturnType<typeof connect>>} */
  let app;
  /** @type {import('../../server/db.js').Sql} */
  const sql = async (strings, ...values) => {
    const { text, params } = compile({ strings, values });
    return (await app.query(text, params)).rows;
  };
  /** @type {import('../../server/db.js').Db} */
  const db = {
    sql,
    async tx(work) {
      await app.query('BEGIN');
      try {
        const result = await work(sql);
        await app.query('COMMIT');
        return result;
      } catch (error) {
        await app.query('ROLLBACK');
        throw error;
      }
    },
  };
  /** @type {`0x${string}`[]} */
  let who;
  /** @type {string} */
  let clean;
  const decoder = createDecoder(robinhood.id);

  beforeAll(async () => {
    [chain, place] = await Promise.all([startLocalChain(), createTestDatabase()]);
    await migrate(place.ownerUrl);
    const url = await place.appUrl();
    real = createDb(url);
    [owner, app] = await Promise.all([connect(place.ownerUrl), connect(url)]);
    who = await Promise.all(
      ['1', '2', '3'].map((digit) => chain.actAs(/** @type {any} */ (`0x${digit.repeat(40)}`))),
    );
    const { usdg, CluznPool, CluznInvite, CluznCompute } = chain.addresses;
    for (const account of who) {
      await chain.giveUsdg(account, 2_000);
      for (const spender of [CluznPool, CluznInvite, CluznCompute]) {
        await chain.send(account, 'TestUSDG', usdg, 'approve', [spender, MOST]);
      }
    }
    await chain.asAdmin('CluznCompute', 'grantRole', ROLES.OPERATOR_ROLE, who[2]);
  }, 120_000);
  afterAll(async () => {
    await Promise.all([owner?.end(), app?.end()]);
    await place?.remove();
  }, 60_000);
  beforeEach(async () => {
    clean = await chain.snapshot();
  });
  afterEach(async () => {
    await chain.restore(clean);
    await owner.query(
      `TRUNCATE ${Object.keys(TABLES).join(', ')}, indexer_state, pool_daily CASCADE`,
    );
  });

  /** @param {number} account @param {string} name @param {string} fn @param {...unknown} args */
  const does = (account, name, fn, ...args) =>
    chain.send(who[account], name, chain.addresses[name], fn, args);

  /**
   * @param {object} [options]
   * @param {(call: { method: string, params?: any }, answer: () => Promise<any>) => Promise<any>} [options.node]
   * @param {import('../../server/db.js').Db} [options.database]
   */
  const setup = ({ node = (_call, answer) => answer(), database = db } = {}) => {
    const request = (/** @type {{ method: string, params?: any }} */ call) =>
      node(call, () => chain.provider.request(call));
    const client = /** @type {any} */ (
      createPublicClient({
        chain: robinhood,
        transport: custom({ request }, { retryCount: 0 }),
        cacheTime: 0,
      })
    );
    const source = createSource({ client, decoder });
    const store = createStore({ db: database, chainId: robinhood.id, decoder });
    const first = chain.firstBlock;
    const readPool = createChainReader({ chain: robinhood, urls: [], client }).pool;
    const indexer = createIndexer({ source, store, first, readPool, safe: 0n, say: () => {} });
    return { indexer, source, store, first, client, db, chainId: robinhood.id, safe: 0n };
  };

  /** Everything the indexer wrote, in one question. */
  const dump = async () => {
    const parts = Object.entries(TABLES).map(
      ([table, order]) =>
        `'${table}', (SELECT coalesce(json_agg(to_jsonb(t) ORDER BY ${order}), '[]') FROM ${table} t)`,
    );
    const { rows } = await owner.query(
      `SELECT json_build_object(${parts.join(', ')},
        'state', (SELECT json_agg(to_jsonb(s) - 'updated_at') FROM indexer_state s)) AS all_of_it`,
    );
    return rows[0].all_of_it;
  };
  /** @param {ReturnType<typeof setup>} parts */
  const isRight = async (parts) => {
    expect((await verify(parts))?.found).toEqual([]);
    const before = await dump();
    await rebuild(parts);
    expect(await dump()).toEqual(before);
    return before;
  };

  /** Agent 1 with a line of 20 USDG from its sponsor, and a pool to draw from. */
  const line = async () => {
    await does(1, 'CluznPool', 'deposit', usd(500), who[1]);
    await does(0, 'CluznRegistry', 'register', 'Atlas', '');
    await does(1, 'CluznInvite', 'invite', 1n, usd(20), MOST);
  };

  return {
    does,
    setup,
    dump,
    isRight,
    line,
    db,
    chain: () => chain,
    owner: () => owner,
    real: () => real,
  };
}
