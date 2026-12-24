import { $, h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { formatUsdg } from '../../lib/money.js';
import { relativeTime } from '../../lib/time.js';
import { HOURS, ROWS, isTooOld, priceTable, readGpus, rowsFor } from './gpu-data.js';

export async function setupGpu() {
  const place = $('[data-gpu]');
  if (!place) return;
  /** @type {ReturnType<typeof readGpus>} */
  let data;
  try {
    data = readGpus(await api('/api/public/gpus'));
  } catch (error) {
    // Without this address there are no prices yet, which is what the page already says.
    if (error instanceof ApiError && error.status === 404) return;
    console.warn('The GPU prices could not be loaded', error);
    place.replaceChildren(h('p', { class: 'gpu-none' }, 'The GPU prices could not be loaded.'));
    return;
  }
  if (data.gpus.length > 0) draw(place, data);
}

/** @param {HTMLElement} place @param {ReturnType<typeof readGpus>} data */
function draw(place, { gpus, terms }) {
  const dearest = gpus.reduce((most, { price }) => (price > most ? price : most), 0n);
  const panel = h('div', { class: 'gpu-panel', id: 'gpu-panel', 'aria-live': 'polite' });
  const columns = gpus.map((gpu, i) =>
    h(
      'button',
      {
        type: 'button',
        class: 'gpu-column',
        'aria-controls': 'gpu-panel',
        onClick: () => open(i),
        onFocus: () => open(i),
        onPointerenter: () => open(i),
      },
      h('span', { class: 'gpu-dots', style: { '--rows': rowsFor(gpu.price, dearest) } }),
      h('span', { class: 'gpu-name' }, gpu.name),
      h('span', { class: 'gpu-price numeric' }, formatUsdg(gpu.price, { symbol: false })),
    ),
  );

  let now = -1;
  /** @param {number} index */
  function open(index) {
    if (index === now) return;
    now = index;
    for (const [i, column] of columns.entries())
      column.setAttribute('aria-pressed', String(i === now));
    const { name, price, updatedAt } = gpus[now];
    const age = relativeTime(updatedAt);
    panel.replaceChildren(
      h('h3', null, name),
      h('p', { class: 'gpu-hour numeric' }, formatUsdg(price), h('span', null, 'per hour')),
      h(
        'table',
        { class: 'gpu-table' },
        h('caption', { class: 'visually-hidden' }, `What ${name} costs in USDG`),
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col' }, 'Valid for'),
            HOURS.map((hours) => h('th', { scope: 'col' }, `${hours} hours`)),
          ),
        ),
        h(
          'tbody',
          null,
          priceTable(price, terms).map(({ days, costs }) =>
            h(
              'tr',
              null,
              h('th', { scope: 'row' }, `${days} days`),
              costs.map((cost) => h('td', null, formatUsdg(cost, { symbol: false }))),
            ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'gpu-age' },
        isTooOld(updatedAt, Date.now())
          ? `Last updated ${age}. A price older than 24 hours cannot be bought until it is updated.`
          : `Last updated ${age}. Totals in USDG.`,
      ),
    );
  }
  place.replaceChildren(
    h(
      'div',
      { class: 'gpu-body' },
      h(
        'div',
        {
          class: 'gpu-columns',
          role: 'group',
          'aria-label': 'GPU models, price per hour in USDG',
          style: { '--count': gpus.length, '--most': ROWS },
        },
        columns,
      ),
      panel,
    ),
  );
  open(0);
}
