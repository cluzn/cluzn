// What the four backing contracts say about their lines. Nothing is read, and no chain code is
// loaded, until they are deployed.
import { findAddress } from '../../config/addresses.js';
import { chain } from '../../config/chain.js';
import { formatPercentBps, formatUsdg } from '../../lib/money.js';

const DAY = 86_400;
const TIMEOUT = 10_000;

/** @typedef {{ limit: string, fee: string, term: string }} Facts */

/** `limit` is the view with the largest line, or words where the contract has no single number. */
const WAYS = /** @type {const} */ ({
  starter: { contract: 'CluznStarter', limitView: 'maxStarter' },
  invite: { contract: 'CluznInvite', limit: 'What the sponsor locks' },
  seat: { contract: 'CluznSeats', limitView: 'seatLine' },
  collateral: { contract: 'CluznCollateral', limit: 'Half the token value' },
});

/** @param {number} seconds */
const days = (seconds) => {
  const count = Math.round(seconds / DAY);
  return `${count} ${count === 1 ? 'day' : 'days'}`;
};

/** @param {{ limit: bigint | string, feeBps: number, term: number }} raw @returns {Facts} */
export const describeFacts = ({ limit, feeBps, term }) => ({
  limit: typeof limit === 'bigint' ? formatUsdg(limit) : limit,
  fee: `${formatPercentBps(feeBps)}, flat`,
  term: days(term),
});

/** @param {string} way @returns {Promise<Facts | null>} null before the contract is deployed */
export async function readFacts(way) {
  if (!Object.hasOwn(WAYS, way)) throw new Error(`Unknown way "${way}"`);
  const entry = WAYS[/** @type {keyof typeof WAYS} */ (way)];
  const address = findAddress(entry.contract);
  if (!address) return null;

  const { createPublicClient, http, parseAbi } = await import('viem');
  const client = createPublicClient({ chain, transport: http(undefined, { timeout: TIMEOUT }) });
  const abi = parseAbi([
    'function feeBps() view returns (uint16)',
    'function term() view returns (uint32)',
    'function maxStarter() view returns (uint128)',
    'function seatLine() view returns (uint128)',
  ]);
  const [feeBps, term, limit] = await Promise.all([
    client.readContract({ address, abi, functionName: 'feeBps' }),
    client.readContract({ address, abi, functionName: 'term' }),
    'limitView' in entry
      ? client.readContract({ address, abi, functionName: entry.limitView })
      : entry.limit,
  ]);
  return describeFacts({ limit, feeBps, term });
}
