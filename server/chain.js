// Reads the chain for the API. The addresses come from src/config/addresses.js and nowhere else.
import { createPublicClient, fallback, http, parseAbi, verifyMessage } from 'viem';
import lens from '../abi/CluznLens.json' with { type: 'json' };
import registry from '../abi/CluznRegistry.json' with { type: 'json' };
import score from '../abi/CluznScore.json' with { type: 'json' };
import { findAddress, getAddress, listAddresses } from '../src/config/addresses.js';
import { createComputeReader } from './compute-chain.js';
import { HttpError } from './errors.js';

const TIMEOUT = 4_000;

/** One question for each contract. Most can be paused. The others only show that they are there. */
const SIGNS = parseAbi([
  'function paused() view returns (bool)',
  'function totalSupply() view returns (uint256)',
  'function getMinDelay() view returns (uint256)',
  'function DEFAULT_ADMIN_ROLE() view returns (bytes32)',
  'function registry() view returns (address)',
]);
/** @type {Record<string, 'totalSupply' | 'getMinDelay' | 'DEFAULT_ADMIN_ROLE' | 'registry'>} */
const NEVER_PAUSED = {
  CluznToken: 'totalSupply',
  CluznGuard: 'DEFAULT_ADMIN_ROLE',
  CluznTimelock: 'getMinDelay',
  CluznLens: 'registry',
};

const unavailable = () =>
  new HttpError(503, 'chain_unavailable', 'The chain did not answer. Try again soon.', {
    'retry-after': '5',
  });

/**
 * @param {{ chain: import('viem').Chain, urls: string[], timeout?: number, batch?: boolean }} options
 *   urls: the first one that answers is used. batch: what is asked in the same moment travels as one call
 */
export function createChainClient({ chain, urls, timeout = TIMEOUT, batch = false }) {
  // Without an address of our own the public one of the chain has to do.
  const transports = (urls.length > 0 ? urls : [undefined]).map((url) =>
    http(url, { timeout, retryCount: 0 }),
  );
  return /** @type {import('viem').PublicClient} */ (
    createPublicClient({
      chain,
      transport: fallback(transports, { retryCount: 0 }),
      ...(batch && { batch: { multicall: { batchSize: 32_768, wait: 4 } } }),
    })
  );
}

/** @param {{ chain: import('viem').Chain, urls: string[], client?: import('viem').PublicClient }} options client: tests bring their own */
export function createChainReader({ chain, urls, client = createChainClient({ chain, urls }) }) {
  /** viem writes the address of the RPC into its messages, and that contains our key.
   * @param {string} what @param {unknown} error @returns {never} */
  const fail = (what, error) => {
    console.warn(`${what} could not be read: ${/** @type {Error} */ (error).name}`);
    throw unavailable();
  };

  return {
    ...createComputeReader(client, { chainId: chain.id, fail }),

    /** The newest block, and when it was made. */
    async head() {
      const { number, timestamp } = await client.getBlock();
      return { block: number, time: new Date(Number(timestamp) * 1000) };
    },

    /**
     * Most wallets are a key, which can be checked right here. Wallets that are contracts have to be
     * asked on the chain (EIP-1271), also before they are deployed (ERC-6492).
     *
     * @param {{ address: `0x${string}`, message: string, signature: `0x${string}` }} signed
     */
    async isSignedBy(signed) {
      // It throws when the signature has the wrong shape for a key, as those of contracts do.
      if (await verifyMessage(signed).catch(() => false)) return true;
      try {
        // viem calls a chain that does not answer a wrong signature. This question fails loudly instead.
        await client.getCode({ address: signed.address });
        return await client.verifyMessage(signed);
      } catch (error) {
        console.warn(`A signature could not be checked: ${/** @type {Error} */ (error).name}`);
        throw unavailable();
      }
    },

    /**
     * Whether a wallet is the owner or the signing wallet of an agent.
     *
     * @param {`0x${string}`} wallet
     * @param {bigint} agentId
     * @returns {Promise<boolean>}
     */
    async controls(wallet, agentId) {
      try {
        return Boolean(
          await client.readContract({
            address: getAddress('CluznRegistry', chain.id),
            abi: /** @type {import('viem').Abi} */ (registry),
            functionName: 'controls',
            args: [wallet, agentId],
          }),
        );
      } catch (error) {
        console.warn(`An agent could not be checked: ${/** @type {Error} */ (error).name}`);
        throw unavailable();
      }
    },

    /** The score of an agent as the contract gives it. @param {string} agentId @returns {Promise<number>} */
    async score(agentId) {
      try {
        return Number(
          await client.readContract({
            address: getAddress('CluznScore', chain.id),
            abi: /** @type {import('viem').Abi} */ (score),
            functionName: 'scoreOf',
            args: [BigInt(agentId)],
          }),
        );
      } catch (error) {
        return fail('A score', error);
      }
    },

    /**
     * Our contracts and whether each one answers right now.
     *
     * @returns {Promise<{ name: string, address: string, state: 'running' | 'paused' | 'always_on' | 'down' }[]>}
     */
    async contracts() {
      const ours = listAddresses(chain.id).filter(({ name }) => name !== 'usdg');
      if (ours.length === 0) return [];
      try {
        const answers = await client.multicall({
          contracts: ours.map(({ name, address }) => ({
            address,
            abi: SIGNS,
            functionName: NEVER_PAUSED[name] ?? /** @type {const} */ ('paused'),
          })),
        });
        return ours.map(({ name, address }, i) => {
          const { status, result } = answers[i];
          if (status !== 'success') return { name, address, state: 'down' };
          if (NEVER_PAUSED[name]) return { name, address, state: 'always_on' };
          return { name, address, state: result ? 'paused' : 'running' };
        });
      } catch (error) {
        return fail('The contracts', error);
      }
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
        return fail('The pool', error);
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
