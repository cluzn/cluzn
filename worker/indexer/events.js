// Turns the logs of our contracts into rows for chain_events.
import { decodeEventLog } from 'viem';
import burner from '../../abi/CluznBurner.json' with { type: 'json' };
import collateral from '../../abi/CluznCollateral.json' with { type: 'json' };
import compute from '../../abi/CluznCompute.json' with { type: 'json' };
import guard from '../../abi/CluznGuard.json' with { type: 'json' };
import invite from '../../abi/CluznInvite.json' with { type: 'json' };
import pool from '../../abi/CluznPool.json' with { type: 'json' };
import priceBook from '../../abi/CluznPriceBook.json' with { type: 'json' };
import registry from '../../abi/CluznRegistry.json' with { type: 'json' };
import router from '../../abi/CluznRouter.json' with { type: 'json' };
import score from '../../abi/CluznScore.json' with { type: 'json' };
import seats from '../../abi/CluznSeats.json' with { type: 'json' };
import staking from '../../abi/CluznStaking.json' with { type: 'json' };
import starter from '../../abi/CluznStarter.json' with { type: 'json' };
import timelock from '../../abi/CluznTimelock.json' with { type: 'json' };
import { getAddress } from '../../src/config/addresses.js';

/** CluznLens has no events. CluznToken only has those of every token: each trade would wake the database,
 * and no page shows them. */
const ABIS = {
  CluznBurner: burner,
  CluznCollateral: collateral,
  CluznCompute: compute,
  CluznGuard: guard,
  CluznInvite: invite,
  CluznPool: pool,
  CluznPriceBook: priceBook,
  CluznRegistry: registry,
  CluznRouter: router,
  CluznScore: score,
  CluznSeats: seats,
  CluznStaking: staking,
  CluznStarter: starter,
  CluznTimelock: timelock,
};
/** Shares of the pool are a token as well. Deposits and withdrawals have events of their own. */
const LEFT_OUT = new Set(['Transfer', 'Approval']);

/** @typedef {`0x${string}`} Hex */
/** @typedef {{ address: string, topics: Hex[], data: Hex, blockNumber: bigint, blockHash: Hex, transactionHash: Hex, logIndex: number }} Log */
/**
 * @typedef {object} ChainEvent
 * @property {string} txHash
 * @property {number} logIndex
 * @property {bigint} block
 * @property {string} blockHash
 * @property {string} time ISO 8601
 * @property {string} contract its address, in lower case
 * @property {string} source its name
 * @property {string} name
 * @property {Record<string, any>} args whole numbers as text, addresses in lower case
 */

/** Postgres cannot store the character zero, and a stranger may put it into a name. @param {string} text */
export const storable = (text) => text.replaceAll('\0', '\uFFFD');

/** @param {unknown} value @returns {unknown} */
function plain(value) {
  if (typeof value === 'bigint' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== 'string') return value;
  return /^0x[0-9a-f]{40}$/i.test(value) ? value.toLowerCase() : storable(value);
}

/** @param {number} chainId */
export function createDecoder(chainId) {
  const contracts = new Map(
    Object.entries(ABIS).map(([name, abi]) => [
      getAddress(/** @type {keyof typeof ABIS} */ (name), chainId).toLowerCase(),
      { name, abi: /** @type {import('viem').Abi} */ (abi) },
    ]),
  );
  return {
    addresses: /** @type {Hex[]} */ ([...contracts.keys()]),

    /** Null when nobody needs it. @param {Log} log @returns {Omit<ChainEvent, 'time'> | null} */
    decode(log) {
      const contract = log.address.toLowerCase();
      const known = contracts.get(contract);
      if (!known) throw new Error(`The node sent an event of ${contract}, which is not ours`);
      const { eventName, args } = decodeEventLog({
        abi: known.abi,
        topics: /** @type {any} */ (log.topics),
        data: log.data,
      });
      const name = String(eventName);
      if (LEFT_OUT.has(name)) return null;
      return {
        txHash: log.transactionHash.toLowerCase(),
        logIndex: Number(log.logIndex),
        block: log.blockNumber,
        blockHash: log.blockHash.toLowerCase(),
        contract,
        source: known.name,
        name,
        args: Object.fromEntries(
          Object.entries(args ?? {}).map(([key, value]) => [key, plain(value)]),
        ),
      };
    },
    /** @param {string} address in lower case */
    nameOf: (address) => contracts.get(address)?.name ?? null,
  };
}
/** @typedef {ReturnType<typeof createDecoder>} Decoder */
