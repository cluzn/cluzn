import './button.css';
import { h } from '../lib/dom.js';

/**
 * @typedef {object} ButtonProps
 * @property {string} label
 * @property {'primary' | 'secondary' | 'quiet' | 'danger'} [kind]
 * @property {36 | 44 | 52} [size]
 * @property {'button' | 'submit'} [type]
 * @property {string} [href] makes it a link that looks like a button
 * @property {boolean} [disabled]
 * @property {string | null} [busy] what is happening right now, for example "Waiting for wallet"
 * @property {string[]} [busyLabels] every text that busy can take, so that room is kept for the longest
 * @property {(event: MouseEvent) => void} [onClick]
 */

/** @param {ButtonProps} initial */
export function button(initial) {
  /** @type {ButtonProps} */
  let props = { ...initial };
  const text = h('span', { class: 'button-text' });
  const room = h('span', { class: 'button-room', 'aria-hidden': 'true' });
  const inner = h('span', { class: 'button-inner' }, text, room);
  const element = props.href
    ? h('a', { href: props.href }, inner)
    : h('button', { type: props.type ?? 'button' }, inner);

  element.addEventListener('click', (event) => {
    // Busy buttons keep their focus, so they are not disabled and have to refuse the click here.
    if (props.busy || props.disabled) {
      event.preventDefault();
      event.stopImmediatePropagation();
    } else props.onClick?.(event);
  });

  /** @param {Partial<ButtonProps>} [change] */
  const update = (change = {}) => {
    const wasBusy = Boolean(props.busy);
    props = { ...props, ...change };
    const { label, kind = 'secondary', size = 44, busy, busyLabels = [], disabled = false } = props;
    if (busy && !wasBusy) element.style.minWidth = `${element.offsetWidth}px`;
    if (!busy) element.style.minWidth = '';
    element.className = `button button-${kind} button-${size}`;
    text.textContent = busy || label;
    text.classList.toggle('is-busy', Boolean(busy));
    room.replaceChildren(
      h('span', null, label),
      ...busyLabels.map((item) => h('span', { class: 'is-busy' }, item)),
    );
    element.toggleAttribute('disabled', disabled);
    if (busy) element.setAttribute('aria-disabled', 'true');
    else element.removeAttribute('aria-disabled');
  };
  update();
  return { element, update };
}
