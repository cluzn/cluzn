/**
 * Where an arrow key leads in a row of options. It wraps around at both ends.
 *
 * @param {string} key
 * @param {number} index
 * @param {number} count
 * @returns {number | null} null when the key does not move
 */
export function nextIndex(key, index, count) {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}
