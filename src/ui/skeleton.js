// Uses the class names of the real components, so that the page does not jump when the data arrives.
import './skeleton.css';
import './stat.css';
import './table.css';
import { h } from '../lib/dom.js';

/** @typedef {{ like: 'stats' | 'table' | 'text', rows?: number, columns?: number }} SkeletonProps */

/** @param {number} percent */
const bar = (percent) => h('span', { class: 'skeleton-bar', style: { width: `${percent}%` } });

/** @param {number} count @param {(index: number) => Node} build */
const times = (count, build) => Array.from({ length: count }, (_, i) => build(i));

const shapes = {
  /** @param {number} _rows @param {number} columns */
  stats: (_rows, columns) =>
    h(
      'div',
      { class: 'stats' },
      times(columns, () =>
        h(
          'div',
          { class: 'stat' },
          h('p', { class: 'stat-label' }, bar(50)),
          h('p', { class: 'stat-value' }, bar(80)),
        ),
      ),
    ),
  /** @param {number} rows @param {number} columns */
  table: (rows, columns) => {
    /** @param {string} tag @param {number} width */
    const row = (tag, width) =>
      h(
        'tr',
        null,
        times(columns, (i) => h(tag, null, bar(i === 0 ? width : width - 20))),
      );
    const body = times(rows, () => row('td', 80));
    return h('table', { class: 'table' }, h('thead', null, row('th', 60)), h('tbody', null, body));
  },
  /** @param {number} rows */
  text: (rows) =>
    h(
      'div',
      null,
      times(rows, (i) => h('p', null, bar(i === rows - 1 ? 60 : 100))),
    ),
};

/** @param {SkeletonProps} initial */
export function skeleton(initial) {
  const element = h('div', { class: 'skeleton', role: 'status' });

  /** @param {SkeletonProps} props */
  const update = ({ like, rows = 3, columns = 3 }) => {
    element.replaceChildren(
      h('span', { class: 'visually-hidden' }, 'Loading'),
      h('div', { 'aria-hidden': 'true' }, shapes[like](rows, columns)),
    );
  };
  update(initial);
  return { element, update };
}
