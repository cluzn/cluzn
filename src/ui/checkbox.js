import './checkbox.css';
import { h } from '../lib/dom.js';

/**
 * @typedef {object} CheckboxProps
 * @property {string} label
 * @property {boolean} [checked]
 * @property {(checked: boolean) => void} [onChange]
 */

/** @param {CheckboxProps} initial */
export function checkbox(initial) {
  let props = { ...initial };
  const text = h('span');
  const input = /** @type {HTMLInputElement} */ (
    h('input', {
      type: 'checkbox',
      class: 'checkbox-input',
      onChange: () => props.onChange?.(input.checked),
    })
  );
  const element = h('label', { class: 'checkbox' }, input, text);

  /** @param {Partial<CheckboxProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    text.textContent = props.label;
    if ('checked' in change) input.checked = Boolean(change.checked);
  };
  update(initial);
  return { element, input, update };
}
