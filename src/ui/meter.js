import './meter.css';
import { h, svg } from '../lib/dom.js';
import { nextId } from './id.js';

const DOTS = 40;
const PITCH = 12;
const DOT = 6;

/**
 * How many of the 40 dots are lit. The first one lights up for any amount above zero and the last one
 * only when it is really full, so that the picture never rounds a little to nothing or nearly to all.
 *
 * @param {bigint} value
 * @param {bigint} max
 */
export function litDots(value, max) {
  if (max <= 0n || value <= 0n) return 0;
  if (value >= max) return DOTS;
  return Math.min(DOTS - 1, Math.max(1, Number((value * BigInt(DOTS)) / max)));
}

/** A row of dots with nothing lit, the voice at rest. */
export function dotRow() {
  const dots = Array.from({ length: DOTS }, (_, i) =>
    svg('rect', { x: i * PITCH, y: 0, width: DOT, height: DOT }),
  );
  const width = DOTS * PITCH - (PITCH - DOT);
  const row = svg(
    'svg',
    { class: 'dots', viewBox: `0 0 ${width} ${DOT}`, 'aria-hidden': 'true' },
    dots,
  );
  return { row, dots };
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
    const lit = value === null ? 0 : litDots(value, max);
    for (const [i, dot] of dots.entries()) {
      dot.setAttribute('class', i < lit ? (i === lit - 1 ? 'is-tip' : 'is-lit') : '');
    }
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
