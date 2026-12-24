// What lending really brought, from the prices of the past. Never a promise for the future.

const DAY = 86_400_000;
/** With less than this, one single loan would look like a trend. */
export const FEWEST_DAYS = 14;

/** @typedef {{ day: string, sharePrice: string }} DayPrice */

/**
 * @param {DayPrice[]} days oldest first
 * @returns {{ percent: bigint, days: number, from: string, to: string } | null} percent with six
 *   decimals. Null while the history is too short.
 */
export function realisedYield(days) {
  const [first, last] = [days[0], days.at(-1)];
  if (!first || !last) return null;
  const length = Math.round((Date.parse(last.day) - Date.parse(first.day)) / DAY);
  const [start, end] = [BigInt(first.sharePrice), BigInt(last.sharePrice)];
  if (length < FEWEST_DAYS || start === 0n) return null;
  return {
    percent: ((end - start) * 100_000_000n) / start,
    days: length,
    from: first.day,
    to: last.day,
  };
}
