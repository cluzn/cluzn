import { svg } from '../lib/dom.js';

const LINES = 18;
const POINTS = 240;

/**
 * One closed line of a banknote rosette: a circle whose radius swings `petals` times around.
 *
 * @param {number} petals @param {number} radius @param {number} swing @param {number} phase
 */
export function rosetteLine(petals, radius, swing, phase) {
  let d = '';
  for (let i = 0; i < POINTS; i += 1) {
    const angle = (i / POINTS) * Math.PI * 2;
    const r = radius + swing * Math.sin(petals * angle + phase);
    d += `${i ? 'L' : 'M'}${(r * Math.cos(angle)).toFixed(1)} ${(r * Math.sin(angle)).toFixed(1)}`;
  }
  return `${d}Z`;
}

/**
 * The engraving in the head of a page. Each page has its own number of petals, the way each note of
 * a currency has its own rosette.
 *
 * @param {number} petals
 */
export function engraving(petals) {
  /** @param {string} name @param {number} radius @param {number} swing @param {number} count @param {number} speed */
  const ring = (name, radius, swing, count, speed) => {
    const lines = Array.from({ length: count }, (_, i) =>
      rosetteLine(petals * speed, radius, swing * Math.cos((i / count) * Math.PI), (i / count) * 2),
    );
    return svg('path', { class: name, d: lines.join('') });
  };
  return svg(
    'svg',
    { viewBox: '-300 -300 600 600', 'aria-hidden': 'true' },
    ring('engraving-green', 210, 84, LINES, 1),
    ring('engraving-gold', 96, 34, LINES / 2, 2),
  );
}
