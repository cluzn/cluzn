// Reads single numbers from a contract. The chain code is only loaded when there is a contract to ask.
import { findAddress } from '../../config/addresses.js';
import { chain } from '../../config/chain.js';

const TIMEOUT = 10_000;

/**
 * @template {string} K
 * @param {import('../../config/addresses.js').ContractName} contract
 * @param {Record<K, string>} views the name of each view and the type it returns
 * @returns {Promise<Record<K, any> | null>} null before the contract is deployed
 */
export async function readViews(contract, views) {
  const address = findAddress(contract);
  if (!address) return null;
  const { createPublicClient, http, parseAbi } = await import('viem');
  const client = createPublicClient({ chain, transport: http(undefined, { timeout: TIMEOUT }) });
  const entries = await Promise.all(
    Object.entries(views).map(async ([name, type]) => {
      const abi = parseAbi([/** @type {any} */ (`function ${name}() view returns (${type})`)]);
      return [
        name,
        await client.readContract({ address, abi, functionName: /** @type {any} */ (name) }),
      ];
    }),
  );
  return Object.fromEntries(entries);
}
