import './tabs.css';
import { h } from '../lib/dom.js';
import { nextId } from './id.js';
import { nextIndex } from './roving.js';

/**
 * @typedef {object} TabsProps
 * @property {string} label
 * @property {{ id: string, label: string, content: Node }[]} items
 * @property {string} [value] id of the open tab, the first one by default
 * @property {(id: string) => void} [onChange]
 */

/** @param {TabsProps} initial */
export function tabs(initial) {
  let props = { ...initial, value: initial.value ?? initial.items[0].id };
  const { items } = props;
  const prefix = nextId('tabs');
  const buttons = items.map((item) =>
    h(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: 'tab',
        id: `${prefix}-${item.id}`,
        'aria-controls': `${prefix}-${item.id}-panel`,
        onClick: () => choose(item.id),
      },
      item.label,
    ),
  );
  const panels = items.map((item) =>
    h(
      'div',
      {
        role: 'tabpanel',
        class: 'tab-panel',
        id: `${prefix}-${item.id}-panel`,
        'aria-labelledby': `${prefix}-${item.id}`,
        tabindex: 0,
      },
      item.content,
    ),
  );
  const list = h('div', { class: 'tab-list', role: 'tablist' }, buttons);
  const element = h('div', { class: 'tabs' }, list, panels);

  /** @param {string} id */
  function choose(id) {
    if (id === props.value) return;
    update({ value: id });
    props.onChange?.(id);
  }
  list.addEventListener('keydown', (event) => {
    const now = items.findIndex((item) => item.id === props.value);
    const next = nextIndex(event.key, now, items.length);
    if (next === null) return;
    event.preventDefault();
    choose(items[next].id);
    buttons[next].focus();
  });

  /** @param {Partial<Omit<TabsProps, 'items'>>} [change] */
  function update(change = {}) {
    props = { ...props, ...change };
    list.setAttribute('aria-label', props.label);
    for (const [i, item] of items.entries()) {
      const open = item.id === props.value;
      buttons[i].setAttribute('aria-selected', String(open));
      buttons[i].tabIndex = open ? 0 : -1;
      panels[i].hidden = !open;
    }
  }
  update();
  return { element, update };
}
