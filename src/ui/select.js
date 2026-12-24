import './select.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';
import { nextId } from './id.js';

/**
 * @typedef {object} SelectProps
 * @property {string} label
 * @property {{ value: string, label: string }[]} options
 * @property {string} value
 * @property {(value: string) => void} [onChange]
 */

/** One choice out of a list that can be long. @param {SelectProps} initial */
export function select(initial) {
  let props = { ...initial };
  const id = nextId('select');
  const label = h('label', { class: 'field-label', for: id });
  const input = /** @type {HTMLSelectElement} */ (
    h('select', {
      class: 'field-input select-input',
      id,
      onChange: () => {
        props = { ...props, value: input.value };
        props.onChange?.(input.value);
      },
    })
  );
  const element = h(
    'div',
    { class: 'field' },
    h('div', { class: 'field-head' }, label),
    h('div', { class: 'field-box select-box' }, input, icons.down()),
  );

  /** @param {Partial<SelectProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    label.textContent = props.label;
    const now = [...input.options].map((option) => `${option.value}|${option.text}`).join();
    const next = props.options.map((option) => `${option.value}|${option.label}`).join();
    // An open list would close when its options are replaced.
    if (now !== next) {
      input.replaceChildren(
        ...props.options.map((option) => h('option', { value: option.value }, option.label)),
      );
    }
    input.value = props.value;
  };
  update();
  return { element, input, update };
}
