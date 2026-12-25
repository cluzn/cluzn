import './app/line-card.css';
import './compute/compute.css';
import { client, live } from '../chain/index.js';
import { readDesk, readOrders } from '../chain/desk.js';
import { $, h } from '../lib/dom.js';
import { ApiError, api } from '../lib/http.js';
import { formatMinutes } from '../domain/compute.js';
import { formatUsdg } from '../lib/money.js';
import { button } from '../ui/button.js';
import { empty } from '../ui/empty.js';
import { skeleton } from '../ui/skeleton.js';
import { table } from '../ui/table.js';
import { wallet } from '../wallet/index.js';
import { account, onAccount, setupConnectionNotice, whenChanged } from './app/shared.js';
import { buyPart } from './compute/buy.js';
import { loadHistory } from './compute/history.js';
import { forgetDetails, loadDetails } from './compute/machine-details.js';
import { machineCard } from './compute/machine-card.js';
import { orderCard } from './compute/order-card.js';
import { pricePart } from './compute/prices.js';
import { fillSlot, split } from './parts.js';

/** @typedef {import('../chain/desk.js').Desk} Desk */

const BY_HAND = 'Machines are started by hand and can take a few hours.';
/** Only said when a worker with a provider reported a short time ago. */
const BY_ITSELF = 'Machines are started as soon as our provider has one free.';
let waiting = BY_HAND;

const prices = pricePart();
const buy = buyPart();
fillSlot('desk', split(prices.element, buy.element));
setupConnectionNotice();

// ------------------------------------------------------------------------- prices and buying

live.show({
  element: /** @type {Element} */ ($('[data-slot="desk"]')),
  async read(now) {
    const desk = await readDesk(client);
    // A price gets too old while nothing else changes, so the clock is a part of what is shown.
    return { desk, minute: Math.floor(now / 60) };
  },
  paint({ desk }) {
    prices.update(desk);
    buy.update(desk, live.now());
  },
  fail: () => prices.fail(),
});
void loadHistory().then(prices.setHistory);

// ------------------------------------------------------------------------ orders and machines

/** Clocks of cards that are on screen. @type {(() => void)[]} */
let clocks = [];
const stopClocks = () => {
  for (const stop of clocks) stop();
  clocks = [];
};

/** @param {'orders' | 'machines'} slot @param {string} title @param {string} text */
const showEmpty = (slot, title, text, action = false) =>
  fillSlot(
    slot,
    empty({ title, text }).element,
    ...(action
      ? [button({ label: 'Connect wallet', onClick: () => void wallet.connect() }).element]
      : []),
  );

/** @typedef {{ orders: import('./compute/order-card.js').Order[], jobs: import('./compute/machine-card.js').Machine[], desk: Desk, minute: number, waiting: string, status: string }} Mine */

const mine = whenChanged((/** @type {Mine} */ { orders, jobs, desk }) => {
  const now = live.now();
  const open = orders.filter(({ closed }) => !closed);
  const closed = orders.filter((order) => order.closed);
  if (orders.length === 0) {
    showEmpty(
      'orders',
      'No orders yet',
      'After you buy, this shows the minutes left, the date they expire and what a refund would pay.',
    );
  } else {
    const context = { now, refundFeeBps: desk.refundFeeBps, paused: desk.paused, waiting };
    fillSlot(
      'orders',
      h(
        'div',
        { class: 'line-list' },
        open.map((order) => orderCard(order, context)),
      ),
      ...(closed.length > 0 ? [closedOrders(closed)] : []),
    );
  }

  stopClocks();
  const current = jobs.filter(({ status }) => status === 'requested' || status === 'running');
  const over = jobs.filter((job) => !current.includes(job));
  if (jobs.length === 0) {
    showEmpty(
      'machines',
      'No machines running',
      'You start a machine from an order. Its time used, time left and connection appear here.',
    );
    return;
  }
  const cards = current.map((job) =>
    machineCard(job, { now, waiting, onChange: () => minePart.refresh() }),
  );
  clocks = cards.map(({ stop }) => stop);
  fillSlot(
    'machines',
    ...(cards.length > 0
      ? [
          h(
            'div',
            { class: 'line-list' },
            cards.map(({ element }) => element),
          ),
        ]
      : [h('p', { class: 'dim' }, 'No machine runs right now.')]),
    ...(over.length > 0 ? [pastMachines(over)] : []),
  );
});

/** Painting again must not close it. */
let showsClosed = false;
/** @param {import('./compute/order-card.js').Order[]} rows */
const closedOrders = (rows) =>
  h(
    'details',
    {
      class: 'line-more',
      open: showsClosed,
      onToggle: (/** @type {any} */ { target }) => (showsClosed = target.open),
    },
    h('summary', { 'data-key': 'closed-orders' }, `Closed orders (${rows.length})`),
    table({
      caption: 'Closed orders',
      columns: [
        { key: 'id', label: 'Order', cell: ({ id, gpuName }) => `${id}, ${gpuName}` },
        {
          key: 'used',
          label: 'Used',
          numeric: true,
          cell: ({ minutes }) => formatMinutes(minutes.used),
        },
        { key: 'paid', label: 'Paid', numeric: true, cell: ({ paid }) => formatUsdg(paid) },
      ],
      rows,
    }).element,
  );

/** @param {import('./compute/machine-card.js').Machine[]} rows */
const pastMachines = (rows) =>
  table({
    caption: 'Machines that are over',
    columns: [
      { key: 'id', label: 'Machine', cell: ({ id, gpuName }) => `${id}, ${gpuName}` },
      {
        key: 'result',
        label: 'Result',
        cell: ({ status }) => (status === 'settled' ? 'Settled' : 'Cancelled, nothing charged'),
      },
      {
        key: 'used',
        label: 'Used',
        numeric: true,
        cell: ({ status, minutesUsed }) =>
          status === 'settled' ? formatMinutes(minutesUsed) : 'None',
      },
      {
        key: 'held',
        label: 'Held',
        numeric: true,
        cell: ({ minutesHeld }) => formatMinutes(minutesHeld),
      },
    ],
    rows,
  }).element;

function showLoading() {
  stopClocks();
  mine.reset();
  if (account()) {
    for (const slot of ['orders', 'machines']) {
      fillSlot(slot, skeleton({ like: 'text', rows: 3 }).element);
    }
    return;
  }
  showEmpty(
    'orders',
    'Your orders are behind your wallet',
    'Connect the wallet you bought with.',
    true,
  );
  showEmpty(
    'machines',
    'Your machines are behind your wallet',
    'You start a machine from an order. Its time used, time left and connection appear here.',
  );
}

const minePart = live.show({
  element: /** @type {Element} */ ($('#orders')?.parentElement),
  async read(now) {
    const who = account();
    if (!who) return null;
    const [desk, found] = await Promise.all([readDesk(client), readOrders(client, who)]);
    const nameOf = (/** @type {bigint} */ id) =>
      desk.gpus.find((gpu) => gpu.id === id)?.name ?? `GPU ${id}`;
    const orders = found.map((order) => ({ ...order, gpuName: nameOf(order.gpuId) }));
    const jobs = await Promise.all(
      orders
        .flatMap(({ jobs: own, gpuName }) => own.map((job) => ({ ...job, gpuName })))
        .sort((a, b) => Number(b.id - a.id))
        .map(async (job) => ({
          ...job,
          details:
            job.status === 'requested' || job.status === 'running'
              ? await loadDetails(job.id)
              : null,
        })),
    );
    const { status } = wallet.get();
    return { desk, orders, jobs, minute: Math.floor(now / 60), waiting, status };
  },
  paint(data) {
    if (data) mine.show(data);
  },
  fail() {
    if (!account()) return;
    for (const slot of ['orders', 'machines']) {
      fillSlot(
        slot,
        h('p', { class: 'dim' }, 'This could not be read. We keep trying by ourselves.'),
      );
    }
  },
});

showLoading();
onAccount(() => {
  showLoading();
  minePart.refresh();
});
wallet.subscribe(
  ({ status }) => status === 'signedIn',
  () => {
    forgetDetails();
    minePart.refresh();
  },
);

// ------------------------------------------------------------------------- who starts machines

async function loadStarted() {
  try {
    const { started } = await api('/api/public/machines');
    if (started !== 'automatically') return;
    waiting = BY_ITSELF;
    const text = $('#machines .block-lead');
    if (text) text.textContent = waiting;
    minePart.refresh();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // Then nothing is known, and the careful sentence stays.
    console.warn('Who starts the machines could not be read', error);
  }
}
void loadStarted();
