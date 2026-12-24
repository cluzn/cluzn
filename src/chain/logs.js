// Finds things by their events, for example all agents of one owner. The contracts do not list them.
import { parseEventLogs } from 'viem';
import { findDeployment } from '../config/deployment.js';

/** The public RPC refuses more than ten million blocks at once. That is about eleven days. */
const SPAN = 9_000_000n;
/** Read again next time, because the last blocks can still change. */
const OVERLAP = 600n;
/** Questions at the same time. */
const WIDTH = 4;

/** @typedef {{ address: `0x${string}` | `0x${string}`[], abi: import('viem').Abi, topics: (null | `0x${string}` | `0x${string}`[])[] }} Filter */

/** @param {bigint} value */
const hex = (value) => /** @type {const} */ (`0x${value.toString(16)}`);
/** An address the way it stands in a topic. @param {string} address */
export const asTopic = (address) =>
  /** @type {`0x${string}`} */ (`0x${address.slice(2).toLowerCase().padStart(64, '0')}`);

/**
 * @param {import('viem').PublicClient} client
 * @param {Filter} filter
 * @param {bigint} from
 * @returns {Promise<{ logs: any[], head: bigint }>}
 */
async function readFrom(client, { address, abi, topics }, from) {
  const head = await client.getBlockNumber();
  const starts = [];
  for (let start = from; start <= head || starts.length === 0; start += SPAN) starts.push(start);
  /** @type {any[]} */
  const found = [];
  for (let i = 0; i < starts.length; i += WIDTH) {
    const answers = await Promise.all(
      starts.slice(i, i + WIDTH).map((start) => {
        const last = start + SPAN > head;
        const range = {
          fromBlock: hex(start > head ? head : start),
          // Another node may be a few blocks behind, and refuses a block it does not know.
          toBlock: last ? /** @type {const} */ ('latest') : hex(start + SPAN - 1n),
        };
        return client.request({
          method: 'eth_getLogs',
          params: [{ address, topics, ...range }],
        });
      }),
    );
    found.push(...answers.flat());
  }
  return { logs: parseEventLogs({ abi, logs: found }), head };
}

/**
 * Remembers what it found, so that asking again costs one small question.
 *
 * @param {Filter} filter
 */
export function createScanner(filter) {
  /** @type {Map<string, any>} */
  const known = new Map();
  /** @type {bigint | null} */
  let next = null;

  /** All events so far, oldest first. @param {import('viem').PublicClient} client @returns {Promise<any[]>} */
  return async function scan(client) {
    const first = findDeployment(/** @type {number} */ (client.chain?.id))?.firstBlock;
    if (first === undefined) return [];
    const { logs, head } = await readFrom(client, filter, next ?? first);
    for (const log of logs) known.set(`${log.transactionHash}:${log.logIndex}`, log);
    next = head - OVERLAP > first ? head - OVERLAP : first;
    return [...known.values()].sort(
      (a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex,
    );
  };
}
