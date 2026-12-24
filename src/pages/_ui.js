// Development only: this page is not in the list the build reads. All data on it is made up.
import './_ui.css';
import { $, h } from '../lib/dom.js';
import { formatUsdg, USDG_DECIMALS } from '../lib/money.js';
import { address } from '../ui/address.js';
import { amountField } from '../ui/amount-field.js';
import { button } from '../ui/button.js';
import { checkbox } from '../ui/checkbox.js';
import { barChart, sparkline } from '../ui/chart.js';
import { dialog } from '../ui/dialog.js';
import { empty } from '../ui/empty.js';
import { field } from '../ui/field.js';
import { keyValue } from '../ui/key-value.js';
import { meter } from '../ui/meter.js';
import { notice } from '../ui/notice.js';
import { panel } from '../ui/panel.js';
import { segmented } from '../ui/segmented.js';
import { select } from '../ui/select.js';
import { skeleton } from '../ui/skeleton.js';
import { stat } from '../ui/stat.js';
import { statusMark } from '../ui/status-mark.js';
import { table } from '../ui/table.js';
import { tabs } from '../ui/tabs.js';
import { toast } from '../ui/toast.js';
import { tooltip } from '../ui/tooltip.js';
import { txSteps } from '../ui/tx-steps.js';

const usdg = (/** @type {number} */ whole) => BigInt(whole) * 10n ** BigInt(USDG_DECIMALS);
const SAMPLE_ADDRESS = `0x${'12ab'.repeat(10)}`;
const SAMPLE_HASH = `0x${'34cd'.repeat(16)}`;

/** @param {string} title @param {...Node} parts */
const show = (title, ...parts) =>
  h(
    'section',
    { class: 'block' },
    h('h2', { class: 'heading' }, title),
    h('div', { class: 'flow' }, parts),
  );
/** @param {...Node} parts */
const row = (...parts) => h('div', { class: 'ui-row' }, parts);
/** @param {...Node} parts */
const columns = (...parts) => h('div', { class: 'ui-columns' }, parts);

const kinds = /** @type {const} */ (['primary', 'secondary', 'quiet', 'danger']);
const sizes = /** @type {const} */ ([36, 44, 52]);
const buttons = [
  ...sizes.map((size) =>
    row(...kinds.map((kind) => button({ label: 'Lend USDG', kind, size }).element)),
  ),
  row(
    ...kinds.map(
      (kind) => button({ label: 'Lend USDG', kind, busy: 'Waiting for wallet' }).element,
    ),
  ),
  row(...kinds.map((kind) => button({ label: 'Lend USDG', kind, disabled: true }).element)),
];
const working = button({
  label: 'Press to see it work',
  kind: 'primary',
  size: 52,
  busyLabels: ['Waiting for wallet', 'Sending'],
  onClick() {
    working.update({ busy: 'Waiting for wallet' });
    setTimeout(() => working.update({ busy: 'Sending' }), 1500);
    setTimeout(() => working.update({ busy: null }), 3000);
  },
});

const amounts = [
  amountField({ label: 'Balance known', symbol: 'USDG', decimals: 6, balance: 1_250_500_000n }),
  amountField({ label: 'Balance not known', symbol: 'USDG', decimals: 6 }),
  amountField({ label: 'Too much', symbol: 'USDG', decimals: 6, balance: usdg(5) }),
  amountField({ label: 'Disabled', symbol: 'CLZN', decimals: 18, balance: 0n, disabled: true }),
];
amounts[2].input.value = '12.50';
amounts[2].update();

const states = /** @type {const} */ ([
  'open',
  'drawn',
  'dueSoon',
  'grace',
  'late',
  'defaulted',
  'closed',
]);
const rows = states.map((state, i) => ({
  id: i + 1,
  name: ['Atlas', 'Birch', 'Cobalt', 'Delta', 'Ember', 'A very long agent name to test'][i],
  state,
  debt: i % 2 ? usdg(12 * i) : null,
}));
const lines = table({
  caption: 'Sample lines',
  sort: { key: 'debt', direction: 'descending' },
  href: (line) => `/agent?id=${line.id}`,
  columns: [
    { key: 'name', label: 'Agent', cell: (line) => line.name, sortBy: (line) => line.name },
    { key: 'state', label: 'State', cell: (line) => statusMark({ state: line.state }).element },
    { key: 'wallet', label: 'Wallet', cell: () => address({ value: SAMPLE_ADDRESS }).element },
    {
      key: 'debt',
      label: 'Debt',
      cell: (line) => (line.debt === null ? '–' : formatUsdg(line.debt)),
      sortBy: (line) => line.debt,
      numeric: true,
    },
  ],
  rows,
});

const confirm = dialog({
  title: 'Withdraw 50.00 USDG',
  content: [
    h('p', null, 'The pool pays 50.00 USDG to your wallet. There is no fee.'),
    tooltip({ label: 'Why not everything', text: 'The rest is lent out right now.' }).element,
  ],
  actions: [
    button({ label: 'Withdraw USDG', kind: 'primary', onClick: () => confirm.close() }).element,
    button({ label: 'Cancel', kind: 'quiet', onClick: () => confirm.close() }).element,
  ],
});

const points = [100, 101, 101, 103, 104, 104, 107, 108, 111, 112].map((value, i) => ({
  label: `Day ${i + 1}`,
  value: usdg(value),
}));
const format = (/** @type {bigint} */ value) => formatUsdg(value);

$('#kitchen')?.append(
  show('Button', ...buttons, row(working.element)),
  show(
    'Field',
    columns(
      field({ label: 'Agent name', hint: 'Public, and shown on the board.' }).element,
      field({ label: 'With an error', value: 'x', error: 'This name is too short.' }).element,
      field({ label: 'Disabled', value: 'Atlas', disabled: true }).element,
      field({ label: 'Longer text', rows: 3 }).element,
    ),
  ),
  show('Amount field', columns(...amounts.map(({ element }) => element))),
  show(
    'Segmented control and tabs',
    columns(
      segmented({
        label: 'Two',
        value: 'a',
        options: [
          { value: 'a', label: 'Lend' },
          { value: 'b', label: 'Withdraw' },
        ],
      }).element,
      segmented({
        label: 'Three',
        value: '90',
        options: ['30', '90', '180'].map((value) => ({ value, label: `${value} days` })),
      }).element,
    ),
    tabs({
      label: 'Sample tabs',
      items: ['Starter', 'Invite', 'Seat', 'Collateral'].map((label) => ({
        id: label.toLowerCase(),
        label,
        content: h('p', null, `What ${label} is about.`),
      })),
    }).element,
  ),
  show(
    'Panel, stats and facts',
    columns(
      panel({
        title: 'A panel',
        content: [
          keyValue({
            rows: [
              { label: 'You lend', value: '50.00 USDG' },
              { label: 'Network fee', value: null },
              { label: 'Contract', value: address({ value: SAMPLE_ADDRESS }).element },
            ],
          }).element,
          button({ label: 'Lend USDG', kind: 'primary', size: 52 }).element,
        ],
      }).element,
      h(
        'div',
        { class: 'stats' },
        stat({ label: 'Supplied', value: '1,250.50' }).element,
        stat({ label: 'Up', value: '312', change: { text: '20 this week', direction: 'up' } })
          .element,
        stat({ label: 'Down', value: '48.00', change: { text: '2.00 today', direction: 'down' } })
          .element,
        stat({ label: 'Unknown', value: null }).element,
      ),
    ),
  ),
  show(
    'Choices',
    columns(
      checkbox({ label: 'I have read this and know that I can lose what I lend.' }).element,
      select({
        label: 'For which agent',
        value: '1',
        options: [
          { value: '1', label: 'Atlas' },
          { value: '2', label: 'Borealis' },
        ],
      }).element,
    ),
  ),
  show(
    'Notice',
    columns(
      notice({ title: 'New deposits are paused right now', text: 'Withdrawing stays open.' })
        .element,
      notice({ tone: 'warn', title: 'Due tomorrow', text: 'Repay 10.20 USDG by 16 January.' })
        .element,
      notice({
        tone: 'bad',
        title: 'The transaction failed',
        text: 'The line is already drawn. Nothing was taken from your wallet.',
        action: button({ label: 'Try again', size: 36 }).element,
      }).element,
    ),
  ),
  show(
    'Empty and loading',
    columns(
      empty({
        title: 'No lines yet',
        text: 'Register an agent first.',
        action: { label: 'Register an agent' },
      }).element,
      skeleton({ like: 'text', rows: 4 }).element,
    ),
    skeleton({ like: 'stats', columns: 4 }).element,
    skeleton({ like: 'table', rows: 3, columns: 4 }).element,
  ),
  show('Table', lines.element),
  show(
    'Address and status',
    row(
      address({ value: SAMPLE_ADDRESS }).element,
      address({ value: SAMPLE_HASH, kind: 'transaction' }).element,
    ),
    row(...states.map((state) => statusMark({ state }).element)),
  ),
  show(
    'Dialog, toast and tooltip',
    row(
      button({ label: 'Open dialog', onClick: confirm.open }).element,
      button({ label: 'Done', onClick: () => toast({ tone: 'done', text: 'Lent 50.00 USDG' }) })
        .element,
      button({
        label: 'Info',
        onClick: () => toast({ text: 'You cancelled it. Nothing was sent.' }),
      }).element,
      button({
        label: 'Bad',
        onClick: () =>
          toast({
            tone: 'bad',
            text: 'The server did not answer. Check your connection and try again.',
          }),
      }).element,
      tooltip({ label: 'Utilisation', text: 'The part of the pool that is lent out right now.' })
        .element,
    ),
  ),
  show(
    'Transaction steps',
    columns(
      txSteps({
        steps: [
          { label: 'Allow 50.00 USDG', state: 'confirmed' },
          { label: 'Lend 50.00 USDG', state: 'confirm' },
          { label: 'Update your balance', state: 'waiting' },
        ],
      }).element,
      txSteps({
        steps: [
          { label: 'Allow 50.00 USDG', state: 'confirmed' },
          { label: 'Lend 50.00 USDG', state: 'failed', message: 'The pool is full.' },
        ],
      }).element,
    ),
  ),
  show(
    'Meter',
    columns(
      meter({ label: 'Score', value: 312n, max: 1000n }).element,
      meter({ label: 'Lent out', value: 1n, max: 1000n, text: '0.1%' }).element,
      meter({ label: 'Minutes left', value: 600n, max: 600n }).element,
      meter({ label: 'Not known', value: null, max: 100n }).element,
    ),
  ),
  show(
    'Charts',
    columns(
      sparkline({ title: 'Share price', points, format }).element,
      barChart({ title: 'Repaid per day', points, format }).element,
      barChart({ title: 'Three bars', points: points.slice(0, 3), format }).element,
      sparkline({ title: 'Without data', points: [], format }).element,
    ),
  ),
);
