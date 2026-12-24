import './panel.css';
import { h } from '../lib/dom.js';
import { nextId } from './id.js';

/** @typedef {import('../lib/dom.js').Child} Child */
/** @typedef {{ title?: string, content?: Child, id?: string }} PanelProps */

/** A sheet with one folded corner, for things that can be acted on. @param {PanelProps} initial */
export function panel(initial) {
  const titleId = nextId('panel');
  const title = h('h2', { class: 'panel-title', id: titleId });
  const body = h('div', { class: 'panel-body' });
  const element = h('section', { class: 'panel', id: initial.id }, title, body);

  /** @param {PanelProps} change */
  const update = (change) => {
    if ('title' in change) {
      title.textContent = change.title ?? '';
      title.hidden = !change.title;
      if (change.title) element.setAttribute('aria-labelledby', titleId);
      else element.removeAttribute('aria-labelledby');
    }
    if ('content' in change)
      body.replaceChildren(h('div', { class: 'panel-stack' }, change.content));
  };
  update({ title: undefined, ...initial });
  return { element, update };
}
