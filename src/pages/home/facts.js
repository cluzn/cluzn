// What the four backing contracts say about their lines.
import { formatPercentBps, formatUsdg } from '../../lib/money.js';
import { readViews } from './views.js';

const DAY = 86_400;

/** @typedef {{ limit: string, fee: string, term: string }} Facts */
/** @typedef {{ limit: bigint, feeBps: number, term: number }} Terms */

/**
 * `limitView` is the view with the largest line. Invite and collateral have no number of their own:
 * there the largest line is that of the pool, and `limit` says what decides about it.
 */
const WAYS = /** @type {const} */ ({
  starter: { contract: 'CluznStarter', limitView: 'maxStarter' },
  invite: { contract: 'CluznInvite', limit: 'What the sponsor locks' },
  seat: { contract: 'CluznSeats', limitView: 'seatLine' },
  collateral: { contract: 'CluznCollateral', limit: 'Half the token value' },
});

/** @param {number} seconds */
export const days = (seconds) => {
  const count = Math.round(seconds / DAY);
  return `${count} ${count === 1 ? 'day' : 'days'}`;
};

/** @param {{ limit: bigint | string, feeBps: number, term: number }} raw @returns {Facts} */
export const describeFacts = ({ limit, feeBps, term }) => ({
  limit: typeof limit === 'bigint' ? formatUsdg(limit) : limit,
  fee: `${formatPercentBps(feeBps)}, flat`,
  term: days(term),
});

/** @param {string} way */
function entryOf(way) {
  if (!Object.hasOwn(WAYS, way)) throw new Error(`Unknown way "${way}"`);
  return WAYS[/** @type {keyof typeof WAYS} */ (way)];
}

/** Two parts of the page need the same terms, so each is read once. @type {Map<string, Promise<Terms | null>>} */
const known = new Map();

/** @param {string} way @returns {Promise<Terms | null>} null before the contract is deployed */
export async function readTerms(way) {
  entryOf(way);
  const terms = known.get(way) ?? load(way);
  known.set(way, terms);
  return terms;
}

/** @param {string} way @returns {Promise<Terms | null>} */
async function load(way) {
  const entry = entryOf(way);
  const own = 'limitView' in entry;
  const [views, limits] = await Promise.all([
    readViews(entry.contract, { feeBps: 'uint16', term: 'uint32' }),
    own
      ? readViews(entry.contract, { [entry.limitView]: 'uint128' })
      : readViews('CluznPool', { maxLine: 'uint128' }),
  ]);
  if (!views || !limits) return null;
  return { ...views, limit: Object.values(limits)[0] };
}

/** @param {string} way @returns {Promise<Facts | null>} null before the contract is deployed */
export async function readFacts(way) {
  const entry = entryOf(way);
  const terms = await readTerms(way);
  return terms && describeFacts('limit' in entry ? { ...terms, limit: entry.limit } : terms);
}
