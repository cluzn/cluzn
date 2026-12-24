import './dialog.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';
import { nextId } from './id.js';
import { setupModal } from './modal.js';

/** @typedef {import('../lib/dom.js').Child} Child */
/** @typedef {{ title: string, content: Child, actions?: Node[], onClose?: () => void }} DialogProps */

/** @param {DialogProps} initial */
export function dialog(initial) {
  let props = { ...initial };
  const titleId = nextId('dialog');
  const title = h('h2', { class: 'dialog-title', id: titleId });
  const body = h('div', { class: 'dialog-body' });
  const actions = h('div', { class: 'dialog-actions' });
  const close = h(
    'button',
    { type: 'button', class: 'dialog-close', 'aria-label': 'Close' },
    icons.cross(),
  );
  const sheet = h('div', { class: 'dialog-sheet' }, title, body, actions, close);
  const element = /** @type {HTMLDialogElement} */ (
    h('dialog', { class: 'dialog', 'aria-labelledby': titleId }, sheet)
  );
  const modal = setupModal(element);

  close.addEventListener('click', modal.close);
  // The sheet covers the dialog completely, so only a press on the backdrop lands on the dialog.
  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) modal.close();
  });
  element.addEventListener('close', () => props.onClose?.());

  /** @param {Partial<DialogProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    title.textContent = props.title;
    if ('content' in change)
      body.replaceChildren(h('div', { class: 'dialog-stack' }, change.content));
    if ('actions' in change) actions.replaceChildren(...(change.actions ?? []));
    actions.hidden = !props.actions?.length;
  };
  update(initial);

  return {
    element,
    update,
    close: modal.close,
    open() {
      if (!element.isConnected) document.body.append(element);
      modal.open();
    },
  };
}
