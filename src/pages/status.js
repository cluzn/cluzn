import { h } from '../lib/dom.js';
import { checkApi } from '../shell/api-status.js';
import { table } from '../ui/table.js';
import { fillSlot } from './parts.js';

/** @typedef {{ name: string, job: string, word: import('../shell/api-status.js').ServiceWord | 'Checking' }} Service */

/** @type {Service[]} */
const services = [
  { name: 'API', job: 'Answers this site and your agents', word: 'Checking' },
  { name: 'Database', job: 'Keeps sessions, chats and history', word: 'Not started' },
  { name: 'Chain connection', job: 'Reads Robinhood Chain', word: 'Not started' },
  { name: 'Indexer', job: 'Turns transactions into records', word: 'Not started' },
  { name: 'Assistant', job: 'Answers questions in Ask', word: 'Not started' },
  { name: 'Compute operator', job: 'Starts and stops machines', word: 'Not started' },
  { name: 'Contracts', job: 'Hold the money', word: 'Not started' },
];

const list = table({
  caption: 'Services',
  columns: [
    { key: 'name', label: 'Service', cell: (row) => row.name },
    {
      key: 'word',
      label: 'State',
      cell: (row) => h('span', { class: 'service', 'data-word': row.word }, row.word),
    },
    { key: 'job', label: 'What it does', cell: (row) => row.job },
  ],
  rows: services,
});
fillSlot('services', list.element);

checkApi().then((word) => {
  list.update({
    rows: services.map((service) => (service.name === 'API' ? { ...service, word } : service)),
  });
});
