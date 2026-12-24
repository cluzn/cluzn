import './segmented.css';
import { h } from '../lib/dom.js';
import { nextIndex } from './roving.js';

/**
 * @typedef {object} SegmentedProps
 * @property {string} label
 * @property {{ value: string, label: string }[]} options
 * @property {string} value
 * @property {(value: string) => void} [onChange]
 */

/** One choice out of a few. @param {SegmentedProps} initial */
export function segmented(initial) {
  let props = { ...initial };
  const { options } = props;
  const marker = h('span', { class: 'segmented-marker', 'aria-hidden': 'true' });
  const buttons = options.map((option, index) =>
    h(
      'button',
      { type: 'button', role: 'radio', class: 'segmented-option', onClick: () => choose(index) },
      option.label,
    ),
  );
  const element = h(
    'div',
    { class: 'segmented', role: 'radiogroup', style: { '--count': options.length } },
    marker,
    buttons,
  );

  /** @param {number} index */
  function choose(index) {
    const { value } = options[index];
    if (value === props.value) return;
    update({ value });
    props.onChange?.(value);
  }
  element.addEventListener('keydown', (event) => {
    const now = options.findIndex((option) => option.value === props.value);
    const next = nextIndex(event.key, now, options.length);
    if (next === null) return;
    event.preventDefault();
    choose(next);
    buttons[next].focus();
  });

  /** @param {Partial<Omit<SegmentedProps, 'options'>>} [change] */
  function update(change = {}) {
    props = { ...props, ...change };
    element.setAttribute('aria-label', props.label);
    for (const [i, option] of options.entries()) {
      const chosen = option.value === props.value;
      buttons[i].setAttribute('aria-checked', String(chosen));
      buttons[i].tabIndex = chosen ? 0 : -1;
      if (chosen) element.style.setProperty('--index', String(i));
    }
  }
  update();
  return { element, update };
}
