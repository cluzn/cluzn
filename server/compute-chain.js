// What the server and the worker read from CluznCompute and CluznStarter. Times are milliseconds.
import compute from '../abi/CluznCompute.json' with { type: 'json' };
import starter from '../abi/CluznStarter.json' with { type: 'json' };
import guard from '../abi/CluznGuard.json' with { type: 'json' };
import pool from '../abi/CluznPool.json' with { type: 'json' };
import router from '../abi/CluznRouter.json' with { type: 'json' };
import { decodeFunctionData } from 'viem';
import { getAddress } from '../src/config/addresses.js';

const ABIS = {
  CluznCompute: compute,
  CluznStarter: starter,
  CluznGuard: guard,
  CluznPool: pool,
  CluznRouter: router,
};
const NOBODY = '0x0000000000000000000000000000000000000000';

export const JOB_STATUS = /** @type {const} */ ([
  'none',
  'requested',
  'running',
  'settled',
  'cancelled',
]);

/** @typedef {`0x${string}`} Hex */
/**
 * @typedef {object} ChainJob
 * @property {bigint} id
 * @property {bigint} orderId
 * @property {typeof JOB_STATUS[number]} status
 * @property {number} minutesHeld
 * @property {number} minutesUsed
 * @property {number} requestedAt
 * @property {number} startedAt 0 before the start
 * @property {Hex} specHash
 */

/**
 * @param {import('viem').PublicClient} client
 * @param {{ chainId: number, fail: (what: string, error: unknown) => never }} options
 */
export function createComputeReader(client, { chainId, fail }) {
  /** @param {keyof typeof ABIS} name */
  const contract = (name) => ({
    address: getAddress(name, chainId),
    abi: /** @type {import('viem').Abi} */ (ABIS[name]),
  });
  /** @param {keyof typeof ABIS} name @param {string} functionName @param {...unknown} args @returns {Promise<any>} */
  const read = async (name, functionName, ...args) => {
    try {
      return await client.readContract({ ...contract(name), functionName, args });
    } catch (error) {
      return fail(`${name}.${functionName}`, error);
    }
  };

  return {
    /** @returns {Promise<number>} */
    async jobCount() {
      return Number(await read('CluznCompute', 'jobCount'));
    },
    /** Null when there is no job with this number. @param {bigint} id @returns {Promise<ChainJob | null>} */
    async job(id) {
      const raw = await read('CluznCompute', 'job', id);
      const status = JOB_STATUS[raw.status];
      if (status === 'none') return null;
      return {
        id,
        orderId: raw.orderId,
        status,
        minutesHeld: Number(raw.minutesHeld),
        minutesUsed: Number(raw.minutesUsed),
        requestedAt: Number(raw.requestedAt) * 1000,
        startedAt: Number(raw.startedAt) * 1000,
        specHash: raw.specHash,
      };
    },
    /** Who bought an order, and which GPU. @param {bigint} id @returns {Promise<{ buyer: string, gpuId: bigint } | null>} */
    async order(id) {
      const raw = await read('CluznCompute', 'order', id);
      if (raw.buyer === NOBODY) return null;
      return { buyer: raw.buyer.toLowerCase(), gpuId: BigInt(raw.gpuId) };
    },
    /** @param {bigint} id */
    async gpu(id) {
      const [[name, pricePerHour, updatedAt, enabled], lastChange] = await Promise.all([
        read('CluznCompute', 'gpus', id),
        read('CluznCompute', 'lastPriceChange', id),
      ]);
      return {
        id,
        name: /** @type {string} */ (name),
        price: /** @type {bigint} */ (pricePerHour),
        updatedAt: Number(updatedAt) * 1000,
        changedAt: Number(lastChange) * 1000,
        enabled: /** @type {boolean} */ (enabled),
      };
    },
    /** @returns {Promise<number>} */
    async gpuCount() {
      return Number(await read('CluznCompute', 'gpuCount'));
    },
    /** The open starter line of an agent, 0 without one. @param {bigint} agentId @returns {Promise<bigint>} */
    starterLine: (agentId) => read('CluznStarter', 'activeLine', agentId),

    /**
     * What a transaction did, or null when it is unknown, not confirmed, or not a call to these contracts.
     *
     * @param {Hex} hash
     */
    async sent(hash) {
      let transaction;
      try {
        const [found, receipt] = await Promise.all([
          client.getTransaction({ hash }),
          client.getTransactionReceipt({ hash }),
        ]);
        if (receipt.status !== 'success') return null;
        transaction = found;
      } catch (error) {
        const { name } = /** @type {Error} */ (error);
        if (/^Transaction(Receipt)?NotFoundError$/.test(name)) return null;
        return fail('A transaction', error);
      }
      const name = /** @type {(keyof typeof ABIS)[]} */ (Object.keys(ABIS)).find(
        (item) => contract(item).address.toLowerCase() === transaction.to?.toLowerCase(),
      );
      if (!name) return null;
      let call;
      try {
        call = decodeFunctionData({ abi: contract(name).abi, data: transaction.input });
      } catch {
        // Somebody called it with a function that it does not have.
        return null;
      }
      const { functionName, args = [] } = call;
      return { from: transaction.from.toLowerCase(), contract: name, functionName, args };
    },
  };
}
/** @typedef {ReturnType<typeof createComputeReader>} ComputeReader */
