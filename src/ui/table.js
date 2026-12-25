import './table.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';
import { sortRows } from './sort.js';

/** @typedef {{ key: string, direction: 'ascending' | 'descending' }} Sort */
/**
 * @template T
 * @typedef {object} Column
 * @property {string} key
 * @property {string} label
 * @property {(row: T) => Node | string} cell
 * @property {(row: T) => import('./sort.js').Sortable} [sortBy] makes the column sortable
 * @property {boolean} [sorted] sortable by whoever listens to onSort
 * @property {boolean} [numeric]
 */
/**
 * @template T
 * @typedef {object} TableProps
 * @property {string} caption read out by screen readers
 * @property {Column<T>[]} columns
 * @property {T[]} rows
 * @property {Sort | null} [sort]
 * @property {(sort: Sort) => void} [onSort] the rows arrive in order, for example from the server. Nothing
 *   is sorted here then.
 * @property {(row: T) => string} [href] where a row leads. The first cell becomes a real link.
 * @property {Node | null} [empty] shown instead of rows
 */

/**
 * @template T
 * @param {TableProps<T>} initial
 */
export function table(initial) {
  /** @type {TableProps<T>} */
  let props = { ...initial };
  const { columns } = props;

  /** @param {Column<T>} column */
  const heading = (column) => {
    const kind = column.numeric ? 'is-numeric' : null;
    if (!column.sortBy && !column.sorted)
      return h('th', { scope: 'col', class: kind }, column.label);
    const sortIcon = h('span', { class: 'table-sort-icon' });
    const press = () => {
      const { sort } = props;
      const again = sort?.key === column.key;
      // Numbers start with the largest, names with A.
      const first = column.numeric ? 'descending' : 'ascending';
      const other = sort?.direction === 'ascending' ? 'descending' : 'ascending';
      /** @type {Sort} */
      const next = { key: column.key, direction: again ? other : first };
      update({ sort: next });
      props.onSort?.(next);
    };
    const control = h(
      'button',
      { type: 'button', class: 'table-sort', onClick: press },
      column.label,
      sortIcon,
    );
    return h('th', { scope: 'col', class: kind }, control);
  };

  const headings = columns.map(heading);
  const body = h('tbody');
  const caption = h('caption', { class: 'visually-hidden' });
  const scroller = h(
    'div',
    { class: 'table-scroll', role: 'region', tabindex: 0 },
    h('table', { class: 'table' }, caption, h('thead', null, h('tr', null, headings)), body),
  );
  const nothing = h('div', { class: 'table-empty' });
  const element = h('div', { class: 'table-box' }, scroller, nothing);

  // The whole row can be pressed, but there is one real link in it: it can be opened in a new tab,
  // copied, and reached by keyboard.
  body.addEventListener('click', (event) => {
    const target = /** @type {Element} */ (event.target);
    const link = target.closest('tr')?.querySelector('a[data-row]');
    if (!link || target.closest('a, button') || getSelection()?.toString()) return;
    const { ctrlKey, metaKey, shiftKey } = event;
    link.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey }),
    );
  });

  /** @param {T} row */
  const buildRow = (row) =>
    h(
      'tr',
      { class: props.href ? 'is-link' : null },
      columns.map((column, i) => {
        const content = column.cell(row);
        const link = i === 0 && props.href;
        return h(
          i === 0 ? 'th' : 'td',
          { scope: i === 0 ? 'row' : null, class: column.numeric ? 'is-numeric' : null },
          link ? h('a', { href: link(row), 'data-row': '' }, content) : content,
        );
      }),
    );

  /** @param {Partial<Omit<TableProps<T>, 'columns'>>} [change] */
  function update(change = {}) {
    props = { ...props, ...change };
    const { sort, rows } = props;
    caption.textContent = props.caption;
    scroller.setAttribute('aria-label', props.caption);
    for (const [i, column] of columns.entries()) {
      if (!column.sortBy && !column.sorted) continue;
      const active = sort?.key === column.key ? sort.direction : 'none';
      headings[i].setAttribute('aria-sort', active);
      const icon = { ascending: icons.up, descending: icons.down, none: icons.sort }[active];
      headings[i].querySelector('.table-sort-icon')?.replaceChildren(icon());
    }
    const sortBy = props.onSort
      ? undefined
      : columns.find((column) => column.key === sort?.key)?.sortBy;
    const shown = sort && sortBy ? sortRows(rows, sortBy, sort.direction) : rows;
    body.replaceChildren(...shown.map(buildRow));
    // Headings of columns without a single row say nothing, and on a phone they are cut off.
    scroller.hidden = rows.length === 0 && Boolean(props.empty);
    nothing.replaceChildren(...(rows.length === 0 && props.empty ? [props.empty] : []));
  }
  update();
  return { element, update };
}
