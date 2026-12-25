// Puts the indexer together from the settings. The worker, the rebuild and the check share it.
import { createChainClient, createChainReader } from '../../server/chain.js';
import { createDb } from '../../server/db.js';
import { isDeployed } from '../../src/config/addresses.js';
import { selectChain } from '../../src/config/chain.js';
import { findDeployment } from '../../src/config/deployment.js';
import { createDecoder } from './events.js';
import { createIndexer } from './indexer.js';
import { createSource } from './source.js';
import { createStore } from './store.js';

const NEEDED = /** @type {const} */ (['VITE_CHAIN', 'DATABASE_URL']);
/** Many blocks at once take a node longer than one number. */
const TIMEOUT = 20_000;

/**
 * Null when something is missing. It has said by itself what that is.
 *
 * @param {Partial<import('zod').infer<import('zod').ZodObject<typeof import('../../server/env.js').workerShape>>>} values
 */
export function startIndexer(values) {
  const missing = NEEDED.filter((name) => values[name] === undefined);
  if (missing.length > 0) {
    console.error(`The indexer needs ${missing.join(', ')}. It was not started.`);
    return null;
  }
  const chain = selectChain(values.VITE_CHAIN);
  const deployment = findDeployment(chain.id);
  if (!deployment || !isDeployed(chain.id)) {
    console.error(`There are no contracts on ${chain.name}. The indexer was not started.`);
    return null;
  }
  const urls = [values.RPC_URL, values.RPC_URL_FALLBACK].filter((url) => url !== undefined);
  const client = createChainClient({ chain, urls, timeout: TIMEOUT });
  const db = createDb(/** @type {string} */ (values.DATABASE_URL));
  const decoder = createDecoder(chain.id);
  const source = createSource({ client, decoder });
  const store = createStore({ db, chainId: chain.id, decoder });
  const first = deployment.firstBlock;
  const reader = createChainReader({ chain, urls, client });
  const indexer = createIndexer({ source, store, first, readPool: reader.pool });
  return { indexer, source, store, first, client, db, chainId: chain.id };
}
