// Proposes prices: what the provider asks now, plus our margin. A proposal only waits on /operator.
// Nothing is sent from here.
import { ceilDiv } from '../../src/domain/loan.js';
import { PRICE_COOLDOWN, priceRange } from '../../src/domain/compute.js';

/**
 * The next price for one model, or null when there is nothing to change yet.
 *
 * @param {object} facts
 * @param {bigint} facts.offer what an hour costs us
 * @param {bigint} facts.current the price on the chain
 * @param {number} facts.updatedAt when the contract last heard about this price
 * @param {number} facts.changedAt when it last became a different one
 * @param {number} facts.marginBps
 * @param {number} facts.refreshAfter
 * @param {number} facts.now
 */
export function nextPrice({ offer, current, updatedAt, changedAt, marginBps, refreshAfter, now }) {
  if (offer <= 0n || current <= 0n) return null;
  const wanted = ceilDiv(offer * BigInt(10_000 + marginBps), 10_000n);
  // The contract takes no larger step than this, so a long way is gone in several days.
  const { least, most } = priceRange(current);
  const price = wanted < least ? least : wanted > most ? most : wanted;
  if (price === current) return now - updatedAt > refreshAfter ? current : null;
  return now - changedAt < PRICE_COOLDOWN ? null : price;
}
