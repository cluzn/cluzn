import { indexerState } from '../../repo/indexer.js';

/** The indexer writes at least every half hour, even when nothing happens. */
const INDEXER_SILENT = 40 * 60_000;
const SLOW = 2_000;

/**
 * How a part is doing, in the words of the status page. A part that fails never takes the answer down.
 *
 * @template T
 * @param {() => Promise<T>} ask
 * @returns {Promise<{ state: 'working' | 'slow' | 'down', value: T | null }>}
 */
async function look(ask) {
  const start = performance.now();
  try {
    const value = await ask();
    return { state: performance.now() - start > SLOW ? 'slow' : 'working', value };
  } catch (error) {
    // The message of an RPC error can contain the address with our key.
    console.warn(`Status: a part did not answer (${/** @type {Error} */ (error).name})`);
    return { state: 'down', value: null };
  }
}

/** @param {import('../../create-app.js').Services} services */
export const status =
  ({ db, chain, reader, deployed }) =>
  async () => {
    const [database, rpc] = await Promise.all([
      look(() => indexerState(db.sql, chain.id)),
      look(() => reader.head()),
    ]);
    const last = database.value;
    /** @type {'working' | 'down' | 'not_started' | 'unknown'} */
    let indexer = 'not_started';
    if (database.state === 'down') indexer = 'unknown';
    else if (last) {
      indexer = Date.now() - last.updated_at.getTime() > INDEXER_SILENT ? 'down' : 'working';
    }
    return {
      deployed,
      chain: { id: chain.id, name: chain.name },
      time: new Date(),
      api: { state: 'working' },
      database: { state: database.state },
      rpc: { state: rpc.state, block: rpc.value?.block ?? null, blockTime: rpc.value?.time ?? null },
      indexer: { state: indexer, block: last?.last_block ?? null, updatedAt: last?.updated_at ?? null },
    };
  };
