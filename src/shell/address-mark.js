import { svg } from '../lib/dom.js';

const COLOURS = ['var(--gold-500)', 'var(--em-500)', 'var(--gold-300)', 'var(--em-300)'];

/**
 * A small pattern of dots that is always the same for one address, so that a visitor notices at a
 * glance when it is another one. Five by five, mirrored, drawn from the last digits.
 *
 * @param {string} address
 */
export function addressMark(address) {
  const digits = [...address.toLowerCase().slice(-15)].map((digit) => parseInt(digit, 16));
  const dots = digits.flatMap((digit, i) => {
    // The middle column is always there, or some addresses would show almost nothing.
    const column = i % 3;
    if (column !== 2 && digit % 2 === 0) return [];
    const y = Math.floor(i / 3) * 4;
    const fill = COLOURS[digit >> 2];
    const columns = column === 2 ? [2] : [column, 4 - column];
    return columns.map((x) => svg('rect', { x: x * 4, y, width: 3, height: 3, fill }));
  });
  return svg('svg', { class: 'address-mark', viewBox: '0 0 19 19', 'aria-hidden': 'true' }, dots);
}
