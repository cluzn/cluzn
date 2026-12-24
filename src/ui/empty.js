import './empty.css';
import { h } from '../lib/dom.js';
import { button } from './button.js';
import { dotRow } from './meter.js';

/** @typedef {{ title: string, text: string, action?: import('./button.js').ButtonProps | null }} EmptyProps */

/** Says why there is nothing here and what to do about it. @param {EmptyProps} initial */
export function empty(initial) {
  let props = { ...initial };
  const element = h('div', { class: 'empty' });

  /** @param {Partial<EmptyProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    element.replaceChildren(
      dotRow().row,
      h('p', { class: 'empty-title' }, props.title),
      h('p', { class: 'empty-text' }, props.text),
      ...(props.action ? [button(props.action).element] : []),
    );
  };
  update();
  return { element, update };
}
