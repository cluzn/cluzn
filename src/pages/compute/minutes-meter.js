// The minutes of one order as a row of dots: used, held by machines, and left. Each kind has its own
// shape, and the words under it say the same.
import { h } from '../../lib/dom.js';
import { dotRow } from '../../ui/meter.js';

const KINDS = /** @type {const} */ (['used', 'held', 'left']);
const NAMES = { used: 'Used', held: 'Held by machines', left: 'Left' };
const number = new Intl.NumberFormat('en-US');

/** @typedef {{ total: number, used: number, held: number, left: number }} Minutes */

/**
 * How many dots each kind gets. Whatever is not zero is seen, and together they are always all dots.
 *
 * @param {Minutes} minutes @param {number} dots
 */
export function shareDots({ total, used, held }, dots) {
  if (total <= 0) return { used: 0, held: 0, left: dots };
  const part = (/** @type {number} */ value) =>
    value === 0 ? 0 : Math.max(1, Math.round((value * dots) / total));
  const parts = { used: part(used), held: part(held) };
  const least = used + held < total ? 1 : 0;
  // Rounding up twice can take the last dot of what is left.
  const over = parts.used + parts.held + least - dots;
  if (over > 0) parts[parts.used >= parts.held ? 'used' : 'held'] -= over;
  return { ...parts, left: dots - parts.used - parts.held };
}

/** @param {Minutes} minutes */
export function minutesMeter(minutes) {
  const { row, dots } = dotRow();
  const shares = shareDots(minutes, dots.length);
  const kinds = KINDS.flatMap((kind) => Array.from({ length: shares[kind] }, () => kind));
  for (const [i, dot] of dots.entries()) dot.setAttribute('class', `is-${kinds[i]}`);
  row.classList.add('minutes-dots');
  return h(
    'div',
    { class: 'minutes' },
    row,
    h(
      'dl',
      { class: 'minutes-words' },
      KINDS.map((kind) =>
        h(
          'div',
          { 'data-kind': kind },
          h('dt', null, NAMES[kind]),
          h('dd', { class: 'numeric' }, `${number.format(minutes[kind])} min`),
        ),
      ),
    ),
  );
}
