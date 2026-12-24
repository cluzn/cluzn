import { h } from '../lib/dom.js';
import { button } from '../ui/button.js';
import { empty } from '../ui/empty.js';
import { field } from '../ui/field.js';
import { keyValue } from '../ui/key-value.js';
import { notice } from '../ui/notice.js';
import { panel } from '../ui/panel.js';
import { segmented } from '../ui/segmented.js';
import { table } from '../ui/table.js';
import { fillSlot, split } from './parts.js';

/** @typedef {{ model: string, memory: string, price: string, updated: string }} GpuRow */

/** @type {GpuRow[]} */
const rows = [];

const prices = table({
  caption: 'GPU prices',
  columns: [
    { key: 'model', label: 'Model', cell: (row) => row.model, sortBy: (row) => row.model },
    { key: 'memory', label: 'Memory', cell: (row) => row.memory, numeric: true },
    { key: 'price', label: 'Per hour', cell: (row) => row.price, numeric: true },
    { key: 'updated', label: 'Updated', cell: (row) => row.updated, numeric: true },
  ],
  rows,
  empty: empty({
    title: 'No prices published',
    text: 'Each GPU appears here with its price per hour and the time of the last update. Buying stops when a price is older than 24 hours.',
  }).element,
});

/** @param {string} text */
function hoursError(text) {
  if (text === '') return null;
  const whole = /^\d{1,4}$/.test(text) ? Number(text) : 0;
  return whole >= 1 && whole <= 720 ? null : 'Enter whole hours from 1 to 720.';
}
const hours = field({
  label: 'Hours',
  hint: 'Whole hours, from 1 to 720.',
  attributes: { inputmode: 'numeric', autocomplete: 'off', placeholder: '0' },
  onInput: (text) => hours.update({ error: hoursError(text.trim()) }),
});
const term = segmented({
  label: 'Use them within',
  value: '30',
  options: ['30', '90', '180'].map((days) => ({ value: days, label: `${days} days` })),
});
const order = panel({
  title: 'Buy GPU time',
  content: [
    hours.element,
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, 'Use them within'),
      term.element,
    ),
    keyValue({ rows: [{ label: 'Total', value: null }] }).element,
    button({ label: 'Buy GPU time', kind: 'primary', size: 52, disabled: true }).element,
    notice({
      title: 'GPU time is not on sale yet',
      text: 'No GPU has a price yet. Until one has, nothing on this page can move money.',
    }).element,
  ],
});

fillSlot('desk', split(prices.element, order.element));
fillSlot(
  'orders',
  empty({
    title: 'No orders yet',
    text: 'After you buy, this shows the minutes left, the date they expire and what a refund would pay.',
  }).element,
);
fillSlot(
  'machines',
  empty({
    title: 'No machines running',
    text: 'You start a machine from an order. Its time used, time left and connection appear here.',
  }).element,
);
