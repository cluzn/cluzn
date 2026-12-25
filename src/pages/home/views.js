// Reads single numbers from a contract. The chain code is only loaded when there is a contract to ask.
import { findAddress } from '../../config/addresses.js';

/**
 * @template {string} K
 * @param {import('../../config/addresses.js').ContractName} contract
 * @param {Record<K, string>} views the name of each view and the type it returns
 * @returns {Promise<Record<K, any> | null>} null before the contract is deployed
 */
export async function readViews(contract, views) {
  const address = findAddress(contract);
  if (!address) return null;
  // The client of the other pages, and not a file of its own: a second way to the same library makes the
  // builder join it with the wallet window, and the home page would load all of that.
  const { client } = await import('../../chain/client.js');
  const entries = await Promise.all(
    Object.entries(views).map(async ([name, type]) => {
      const abi = [
        { type: 'function', name, inputs: [], outputs: [{ type }], stateMutability: 'view' },
      ];
      return [name, await client.readContract({ address, abi, functionName: name })];
    }),
  );
  return Object.fromEntries(entries);
}
