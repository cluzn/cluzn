// Reads the chain for the API. The addresses come from src/config/addresses.js and nowhere else.
import { createPublicClient, fallback, http } from 'viem';
import lens from '../abi/CluznLens.json' with { type: 'json' };
import { findAddress } from '../src/config/addresses.js';
import { HttpError } from './errors.js';

const TIMEOUT = 4_000;

/** @param {{ chain: import('viem').Chain, urls: string[] }} options urls: the first one that answers is used */
export function createChainReader({ chain, urls }) {
  // Without an address of our own the public one of the chain has to do.
  const transports = (urls.length > 0 ? urls : [undefined]).map((url) =>
    http(url, { timeout: TIMEOUT, retryCount: 0 }),
  );
  const client = createPublicClient({ chain, transport: fallback(transports, { retryCount: 0 }) });

  return {
    /** The newest block, and when it was made. */
    async head() {
      const { number, timestamp } = await client.getBlock();
      return { block: number, time: new Date(Number(timestamp) * 1000) };
    },

    /** The numbers of the pool, all from the same block. Null before the contracts are deployed. */
    async pool() {
      const address = findAddress('CluznLens', chain.id);
      if (!address) return null;
      try {
        const blockNumber = await client.getBlockNumber();
        const view = await client.readContract({
          address,
          abi: /** @type {import('viem').Abi} */ (lens),
          functionName: 'poolView',
          blockNumber,
        });
        return { ...readPoolView(view), block: blockNumber };
      } catch (error) {
        // viem writes the address of the RPC into its messages, and that contains our key.
        console.warn(`The pool could not be read: ${/** @type {Error} */ (error).name}`);
        throw new HttpError(503, 'chain_unavailable', 'The chain did not answer. Try again soon.', {
          'retry-after': '5',
        });
      }
    },
  };
}

/** @param {any} view what CluznLens.poolView returns */
export const readPoolView = (view) => ({
  totalAssets: view.totalAssets,
  idle: view.idle,
  principal: view.totalPrincipal,
  utilizationBps: Number(view.utilizationBps),
  lockedProfit: view.lockedProfit,
  depositCap: view.depositCap,
  sharePrice: view.sharePrice,
  lineCount: Number(view.lineCount),
  agentCount: Number(view.agentCount),
  paused: view.paused,
});
