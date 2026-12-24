import './key-value.css';
import { h } from '../lib/dom.js';

/** @typedef {{ label: string, value: Node | string | null }} KeyValueRow null: not known yet */

/** Facts in pairs. @param {{ rows: KeyValueRow[] }} initial */
export function keyValue(initial) {
  const element = h('dl', { class: 'key-value' });

  /** @param {{ rows: KeyValueRow[] }} change */
  const update = ({ rows }) => {
    element.replaceChildren(
      ...rows.map(({ label, value }) =>
        h(
          'div',
          null,
          h('dt', null, label),
          h('dd', { class: 'numeric' }, value ?? 'Not known yet'),
        ),
      ),
    );
  };
  update(initial);
  return { element, update };
}
