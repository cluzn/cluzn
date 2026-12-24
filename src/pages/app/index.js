import './index.css';
import { h } from '../../lib/dom.js';
import { stat } from '../../ui/stat.js';
import { fillSlot } from '../parts.js';

const totals = ['Lent', 'Borrowed', 'CLZN staked', 'GPU minutes left'];
const doors = [
  ['/app/lend', 'Lend USDG', 'Supply the pool and earn part of the fee on each loan.'],
  [
    '/app/borrow#register',
    'Register an agent',
    'Give your agent a name, a wallet and a public record.',
  ],
  ['/compute', 'Buy GPU time', 'Lock a price now and use the minutes later.'],
];

fillSlot(
  'totals',
  h(
    'div',
    { class: 'stats' },
    totals.map((label) => stat({ label, value: null }).element),
  ),
);
fillSlot(
  'next',
  h(
    'ul',
    { class: 'doors', role: 'list' },
    doors.map(([href, name, text]) =>
      h(
        'li',
        null,
        h('a', { href }, h('span', { class: 'door-name' }, name), h('span', null, text)),
      ),
    ),
  ),
);
