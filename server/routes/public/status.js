import { lastAnswer } from '../../repo/answers.js';
import { indexerState } from '../../repo/indexer.js';
import { findWorker } from '../../repo/machines.js';

/** The indexer writes at least every half hour, even when nothing happens. */
const INDEXER_SILENT = 40 * 60_000;
/** The operator service reports every half hour at least. */
const OPERATOR_SILENT = 45 * 60_000;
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

/** What a part that writes to the database says about itself.
 * @param {string} database @param {number | null} at when it last wrote @param {number} silent
 * @returns {'working' | 'down' | 'not_started' | 'unknown'} */
function reported(database, at, silent) {
  if (database === 'down') return 'unknown';
  if (at === null) return 'not_started';
  return Date.now() - at > silent ? 'down' : 'working';
}

const ASSISTANT = /** @type {const} */ ({ ready: 'working', starting: 'starting', offline: 'down' });

/** @param {import('../../create-app.js').Services} services */
export const status =
  ({ db, chain, reader, deployed, gateway }) =>
  async () => {
    const [database, rpc, contracts, mind] = await Promise.all([
      look(() =>
        Promise.all([
          indexerState(db.sql, chain.id),
          findWorker(db.sql, 'compute'),
          lastAnswer(db.sql),
        ]),
      ),
      look(() => reader.head()),
      look(() => reader.contracts()),
      gateway ? gateway.health() : null,
    ]);
    const [copy, worker, answer] = database.value ?? [null, null, null];
    const behind =
      copy?.head_block === null || copy?.head_block === undefined
        ? null
        : Math.max(0, Number(BigInt(copy.head_block) - BigInt(copy.last_block)));
    return {
      deployed,
      chain: { id: chain.id, name: chain.name },
      time: new Date(),
      api: { state: 'working' },
      database: { state: database.state },
      rpc: { state: rpc.state, block: rpc.value?.block ?? null, blockTime: rpc.value?.time ?? null },
      indexer: {
        state: reported(database.state, copy ? copy.updated_at.getTime() : null, INDEXER_SILENT),
        block: copy?.last_block ?? null,
        behind,
        updatedAt: copy?.updated_at ?? null,
      },
      // Without its settings it was never switched on, which is not a failure.
      ai: {
        state: mind ? ASSISTANT[mind.state] : 'not_started',
        model: mind?.model ?? answer?.model ?? null,
        lastAnswerAt: answer?.created_at ?? null,
      },
      operator: {
        state: reported(database.state, worker?.seenAt ?? null, OPERATOR_SILENT),
        automatic: worker ? worker.detail.automatic === true && worker.detail.signs === true : null,
        seenAt: worker ? new Date(worker.seenAt) : null,
      },
      contracts: { state: contracts.state, list: contracts.value ?? [] },
    };
  };
