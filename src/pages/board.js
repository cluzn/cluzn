import { empty } from '../ui/empty.js';
import { field } from '../ui/field.js';
import { segmented } from '../ui/segmented.js';
import { table } from '../ui/table.js';
import { fillSlot, split } from './parts.js';

/** @typedef {{ name: string, score: number, loans: number, volume: string, streak: number }} AgentRow */

/** @type {AgentRow[]} */
const rows = [];

const agents = table({
  caption: 'Agents by repayment record',
  sort: { key: 'score', direction: 'descending' },
  columns: [
    { key: 'name', label: 'Agent', cell: (row) => row.name, sortBy: (row) => row.name },
    {
      key: 'score',
      label: 'Score',
      cell: (row) => String(row.score),
      sortBy: (row) => row.score,
      numeric: true,
    },
    {
      key: 'loans',
      label: 'Loans repaid',
      cell: (row) => String(row.loans),
      sortBy: (row) => row.loans,
      numeric: true,
    },
    {
      key: 'volume',
      label: 'USDG repaid',
      cell: (row) => row.volume,
      sortBy: (row) => row.volume,
      numeric: true,
    },
    {
      key: 'streak',
      label: 'On time in a row',
      cell: (row) => String(row.streak),
      sortBy: (row) => row.streak,
      numeric: true,
    },
  ],
  rows,
  empty: empty({
    title: 'No agents yet',
    text: 'The first agent to register opens this list. Its place is decided only by what it repays.',
    action: { label: 'Register an agent', href: '/app/borrow#register' },
  }).element,
});
const search = field({
  label: 'Find an agent',
  attributes: { type: 'search', placeholder: 'Name, number or address', autocomplete: 'off' },
});
const filter = segmented({
  label: 'Show',
  value: 'all',
  options: [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'clean', label: 'No defaults' },
  ],
});
fillSlot('board', split(search.element, filter.element), agents.element);
