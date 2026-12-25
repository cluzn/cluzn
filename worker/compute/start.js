// Puts the operator service together from the settings.
import { createChainClient, createChainReader } from '../../server/chain.js';
import { createDb } from '../../server/db.js';
import { createFieldCrypto } from '../../server/field-crypto.js';
import { isDeployed } from '../../src/config/addresses.js';
import { selectChain } from '../../src/config/chain.js';
import { createRunpod } from './runpod.js';
import { createComputeService } from './service.js';
import { createSigner } from './signer.js';
import { createVast } from './vast.js';

/** What has to be set. RPC_URL may be missing: then the public address of the chain has to do. */
const NEEDED = /** @type {const} */ (['VITE_CHAIN', 'DATABASE_URL', 'FIELD_KEY']);

/** @param {{ provider?: string, key?: string, chainId: number }} options */
export function chooseProvider({ provider, key, chainId }) {
  if (!key || provider === undefined || provider === 'manual') return null;
  return provider === 'vast' ? createVast({ key, chainId }) : createRunpod({ key, chainId });
}

/** @param {Partial<import('zod').infer<import('zod').ZodObject<typeof import('../../server/env.js').workerShape>>>} values */
export function startCompute(values) {
  const missing = NEEDED.filter((name) => values[name] === undefined);
  if (missing.length > 0) {
    console.error(`The operator service needs ${missing.join(', ')}. It was not started.`);
    return null;
  }
  const chain = selectChain(values.VITE_CHAIN);
  if (!isDeployed(chain.id)) {
    console.error(`There are no contracts on ${chain.name}. The operator service was not started.`);
    return null;
  }
  const urls = [values.RPC_URL, values.RPC_URL_FALLBACK].filter((url) => url !== undefined);
  const client = createChainClient({ chain, urls });
  const signer = createSigner({ chain, urls, reader: client, key: values.OPERATOR_PRIVATE_KEY });
  const { COMPUTE_PROVIDER: provider, COMPUTE_API_KEY: key } = values;
  if (provider && provider !== 'manual' && !key) {
    console.warn('COMPUTE_API_KEY is missing, so machines are started by hand.');
  }
  console.log(
    signer
      ? 'Jobs are started and settled with the key of the operator.'
      : 'This worker signs nothing. Start and settle jobs on /operator, from your own wallet.',
  );
  return createComputeService({
    db: createDb(/** @type {string} */ (values.DATABASE_URL)),
    reader: createChainReader({ chain, urls, client }),
    crypto: createFieldCrypto(/** @type {string} */ (values.FIELD_KEY)),
    provider: chooseProvider({ provider, key, chainId: chain.id }),
    signer,
  });
}
