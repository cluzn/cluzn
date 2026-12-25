import './meter.css';
import { h, svg } from '../lib/dom.js';
import { nextId } from './id.js';

const DOTS = 40;
const PITCH = 12;
const DOT = 6;

/**
 * How many of the dots are lit. The first one lights up for any amount above zero and the last one
 * only when it is really full, so that the picture never rounds a little to nothing or nearly to all.
 *
 * @param {bigint} value
 * @param {bigint} max
 * @param {number} [count]
 */
export function litDots(value, max, count = DOTS) {
  if (max <= 0n || value <= 0n) return 0;
  if (value >= max) return count;
  return Math.min(count - 1, Math.max(1, Number((value * BigInt(count)) / max)));
}

/** A row of dots with nothing lit, the voice at rest. @param {number} [count] */
export function dotRow(count = DOTS) {
  const dots = Array.from({ length: count }, (_, i) =>
    svg('rect', { x: i * PITCH, y: 0, width: DOT, height: DOT }),
  );
  const width = count * PITCH - (PITCH - DOT);
  const row = svg(
    'svg',
    { class: 'dots', viewBox: `0 0 ${width} ${DOT}`, 'aria-hidden': 'true' },
    dots,
  );
  return { row, dots };
}

/** Lights the dots up to a value. @param {SVGElement[]} dots @param {bigint} value @param {bigint} max */
export function light(dots, value, max) {
  const lit = litDots(value, max, dots.length);
  for (const [i, dot] of dots.entries()) {
    dot.setAttribute('class', i < lit ? (i === lit - 1 ? 'is-tip' : 'is-lit') : '');
  }
}

/**
 * @typedef {object} MeterProps
 * @property {string} label
 * @property {bigint | null} value null when it is not known yet
 * @property {bigint} max
 * @property {string} [text] the value in words, for example "312 of 1,000"
 */

/** @param {MeterProps} initial */
export function meter(initial) {
  let props = { ...initial };
  const id = nextId('meter');
  const label = h('span', { class: 'meter-label', id });
  const text = h('span', { class: 'meter-text numeric' });
  const { row, dots } = dotRow();
  const bar = h('div', { role: 'meter', 'aria-labelledby': id, 'aria-valuemin': 0 }, row);
  const element = h('div', { class: 'meter' }, h('div', { class: 'meter-head' }, label, text), bar);

  /** @param {Partial<MeterProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { value, max } = props;
    light(dots, value ?? 0n, max);
    const words = value === null ? 'Not known yet' : (props.text ?? `${value} of ${max}`);
    label.textContent = props.label;
    text.textContent = words;
    bar.setAttribute('aria-valuemax', String(max));
    bar.setAttribute('aria-valuenow', String(value ?? 0n));
    bar.setAttribute('aria-valuetext', words);
  };
  update();
  return { element, update };
}
