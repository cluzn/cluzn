import './field.css';
import { h } from '../lib/dom.js';
import { nextId } from './id.js';

/**
 * @typedef {object} FieldProps
 * @property {string} label
 * @property {string} [hint]
 * @property {string | null} [error]
 * @property {Node | string | null} [aside] shown at the end of the label row, for example a balance
 * @property {boolean} [disabled]
 * @property {number} [rows] makes it a text area
 * @property {string} [value]
 * @property {Record<string, any>} [attributes] for the input: type, name, inputmode, placeholder
 * @property {(value: string) => void} [onInput]
 */

/** @param {FieldProps} initial */
export function field(initial) {
  /** @type {FieldProps} */
  let props = { ...initial };
  const id = nextId('field');
  const label = h('label', { class: 'field-label', for: id });
  const aside = h('span', { class: 'field-aside numeric' });
  const hint = h('p', { class: 'field-hint', id: `${id}-hint` });
  const error = h('p', { class: 'field-error', id: `${id}-error`, 'aria-live': 'polite' });
  const input = /** @type {HTMLInputElement} */ (
    h(props.rows ? 'textarea' : 'input', {
      class: 'field-input',
      id,
      type: props.rows ? undefined : 'text',
      rows: props.rows,
      value: props.value,
      ...props.attributes,
      onInput: () => props.onInput?.(input.value),
    })
  );
  const box = h('div', { class: 'field-box' }, input);
  const element = h(
    'div',
    { class: 'field' },
    h('div', { class: 'field-head' }, label, aside),
    box,
    error,
    hint,
  );

  /** @param {Partial<Omit<FieldProps, 'value' | 'rows' | 'attributes'>>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    label.textContent = props.label;
    aside.replaceChildren(props.aside ?? '');
    hint.textContent = props.hint ?? '';
    hint.hidden = !props.hint;
    // Written only when it changes, or a screen reader would repeat it on every key press.
    if (error.textContent !== (props.error ?? '')) error.textContent = props.error ?? '';
    input.disabled = props.disabled ?? false;
    const described = [props.error && error.id, props.hint && hint.id].filter(Boolean).join(' ');
    if (described) input.setAttribute('aria-describedby', described);
    else input.removeAttribute('aria-describedby');
    input.setAttribute('aria-invalid', String(Boolean(props.error)));
  };
  update();
  return { element, input, box, update };
}
