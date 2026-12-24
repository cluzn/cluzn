import './notice.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

/** @typedef {{ tone?: 'info' | 'warn' | 'bad', title: string, text?: string, action?: Node | null }} NoticeProps */

/** @param {NoticeProps} initial */
export function notice(initial) {
  let props = { ...initial };
  const element = h('div', { class: 'notice' });

  /** @param {Partial<NoticeProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { tone = 'info', title, text, action } = props;
    element.dataset.tone = tone;
    // Only a failure interrupts. The rest is read when the visitor gets to it.
    if (tone === 'bad') element.setAttribute('role', 'alert');
    else element.removeAttribute('role');
    element.replaceChildren(
      icons[tone](),
      h(
        'div',
        { class: 'notice-body' },
        h('p', { class: 'notice-title' }, title),
        text && h('p', { class: 'notice-text' }, text),
        action,
      ),
    );
  };
  update();
  return { element, update };
}
