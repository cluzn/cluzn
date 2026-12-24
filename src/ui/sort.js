/** @typedef {string | number | bigint | null | undefined} Sortable */

/** @param {Sortable} a @param {Sortable} b */
function compare(a, b) {
  if (typeof a === 'string' && typeof b === 'string') {
    return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
  }
  // Numbers and BigInt can be compared with each other, but not subtracted.
  return /** @type {any} */ (a) < /** @type {any} */ (b) ? -1 : a === b ? 0 : 1;
}

/**
 * A sorted copy. Equal rows keep their order, and rows without a value stay at the end in both
 * directions, because "not known" is neither the smallest nor the largest.
 *
 * @template T
 * @param {T[]} rows
 * @param {(row: T) => Sortable} valueOf
 * @param {'ascending' | 'descending'} direction
 * @returns {T[]}
 */
export function sortRows(rows, valueOf, direction) {
  const sign = direction === 'ascending' ? 1 : -1;
  const missing = (/** @type {Sortable} */ value) => value === null || value === undefined;
  return [...rows].sort((left, right) => {
    const [a, b] = [valueOf(left), valueOf(right)];
    if (missing(a) || missing(b)) return Number(missing(a)) - Number(missing(b));
    return sign * compare(a, b);
  });
}
