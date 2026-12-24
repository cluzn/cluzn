// The path a loan takes, as rows of dots, and which of them are lit at each moment.
import { clamp } from './scrub.js';

const PITCH = 12;

export const PHASES = 6;
export const MISSED = 5;

/** @typedef {{ phase: number, x: number, y: number, at: number }} Dot at: 0 to 1 along its phase */

/** Each phase is one or more straight stretches, walked in this order.
 * @type {[number, number, number, number][][]} */
const STRETCHES = [
  [
    [262, 530, 382, 530],
    [262, 542, 382, 542],
    [262, 554, 382, 554],
  ],
  [[314, 478, 314, 346]],
  [
    [126, 270, 246, 270],
    [394, 270, 514, 270],
  ],
  [
    [514, 294, 394, 294],
    [246, 294, 126, 294],
  ],
  [[320, 226, 320, 106]],
  [[338, 478, 338, 346]],
];

/** @returns {Dot[]} */
export function routeDots() {
  return STRETCHES.flatMap((stretches, phase) => {
    const places = stretches.flatMap(([x1, y1, x2, y2]) => {
      const steps = Math.floor(Math.hypot(x2 - x1, y2 - y1) / PITCH);
      return Array.from({ length: steps + 1 }, (_, i) => ({
        x: Math.round(x1 + ((x2 - x1) * i) / steps),
        y: Math.round(y1 + ((y2 - y1) * i) / steps),
      }));
    });
    return places.map(({ x, y }, i) => ({ phase, x, y, at: i / (places.length - 1) }));
  });
}

/** @param {number} progress 0 to 1 over the whole section */
export function phaseAt(progress) {
  const scaled = clamp(progress, 0, 1) * PHASES;
  const phase = Math.min(Math.floor(scaled), PHASES - 1);
  // The dots arrive a little before the next step begins, so that each step has a moment of rest.
  return { phase, along: clamp((scaled - phase) / 0.7, 0, 1) };
}

/**
 * @param {Pick<Dot, 'phase' | 'at'>} dot
 * @param {{ phase: number, along: number }} moment
 * @returns {'off' | 'done' | 'now' | 'missed'}
 */
export function dotState({ phase, at }, moment) {
  if (moment.phase === MISSED) {
    // The loan was drawn and never came back: what the backer had locked leaves for the pool.
    if (phase === 0) return at >= moment.along ? 'done' : 'off';
    if (phase === MISSED) return at <= moment.along ? 'missed' : 'off';
    return phase <= 2 ? 'done' : 'off';
  }
  if (phase < moment.phase) return 'done';
  return phase === moment.phase && at <= moment.along ? 'now' : 'off';
}
