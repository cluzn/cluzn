import './stat.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

/**
 * @typedef {object} StatProps
 * @property {string} label
 * @property {string | null} value null when it is not known, which is not the same as zero
 * @property {{ text: string, direction: 'up' | 'down' } | null} [change]
 */

/** @param {StatProps} initial */
export function stat(initial) {
  let props = { ...initial };
  const label = h('p', { class: 'stat-label' });
  const value = h('p', { class: 'stat-value numeric' });
  const change = h('p', { class: 'stat-change numeric' });
  const element = h('div', { class: 'stat' }, label, value, change);

  /** @param {Partial<StatProps>} [next] */
  const update = (next = {}) => {
    props = { ...props, ...next };
    label.textContent = props.label;
    if (props.value === null) {
      value.replaceChildren(
        h('span', { 'aria-hidden': 'true' }, '–'),
        h('span', { class: 'visually-hidden' }, 'Not known yet'),
      );
    } else value.textContent = props.value;
    change.hidden = !props.change;
    if (!props.change) return;
    change.dataset.direction = props.change.direction;
    change.replaceChildren(icons[props.change.direction](), props.change.text);
  };
  update();
  return { element, update };
}
