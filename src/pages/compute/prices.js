// The price table, and up to three models side by side.
import { findModel } from '../../config/gpus.js';
import { PRICE_MAX_AGE, quoteMinutes } from '../../domain/compute.js';
import { h, svg } from '../../lib/dom.js';
import { formatUsdg } from '../../lib/money.js';
import { formatDate, fromChainSeconds, relativeTime } from '../../lib/time.js';
import { share, sparkline } from '../../ui/chart.js';
import { empty } from '../../ui/empty.js';
import { table } from '../../ui/table.js';

/** @typedef {import('../../chain/desk.js').DeskGpu} Gpu */
/** @typedef {import('./history.js').PriceHistory} PriceHistory */

const MOST_COMPARED = 3;
const COMPARED_HOURS = 100;

/** @param {Gpu} gpu */
export const memoryOf = ({ name }) => findModel(name)?.memory ?? null;
const memoryText = (/** @type {Gpu} */ gpu) => {
  const memory = memoryOf(gpu);
  return memory === null ? 'Not known' : `${memory} GB`;
};

/** Whether the contract would still sell at this price. @param {Gpu} gpu @param {number} now seconds @param {number} [maxAge] seconds */
export const isFresh = ({ updatedAt }, now, maxAge = PRICE_MAX_AGE / 1000) =>
  now - updatedAt <= maxAge;

/** A line without axes. The words next to it say the same. @param {import('./history.js').PricePoint[]} points */
function smallLine(points) {
  const values = points.map(({ value }) => value);
  const low = values.reduce((a, b) => (b < a ? b : a));
  const high = values.reduce((a, b) => (b > a ? b : a));
  const d = values
    .map((value, i) => {
      const x = (i / (values.length - 1)) * 100;
      return `${i ? 'L' : 'M'}${x} ${27 - 26 * share(value, low, high)}`;
    })
    .join('');
  return h(
    'span',
    { class: 'price-line' },
    svg(
      'svg',
      { viewBox: '0 0 100 28', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
      svg('path', { d, 'vector-effect': 'non-scaling-stroke' }),
    ),
    h(
      'span',
      { class: 'visually-hidden' },
      `From ${formatUsdg(values[0])} to ${formatUsdg(values[values.length - 1])}`,
    ),
  );
}

export function pricePart() {
  /** @type {Gpu[]} */
  let gpus = [];
  /** @type {PriceHistory} */
  let history = new Map();
  /** @type {bigint[]} */
  let chosen = [];

  const nothing = empty({
    title: 'Reading the prices',
    text: 'They come straight from the chain.',
  });
  const prices = table({
    caption: 'GPU prices',
    columns: [
      {
        key: 'model',
        label: 'Model',
        cell: (/** @type {Gpu} */ gpu) => gpu.name,
        sortBy: (gpu) => gpu.name,
      },
      {
        key: 'memory',
        label: 'Memory',
        cell: memoryText,
        sortBy: (gpu) => memoryOf(gpu) ?? 0,
        numeric: true,
      },
      {
        key: 'price',
        label: 'Per hour',
        cell: (gpu) => (gpu.enabled ? formatUsdg(gpu.price) : 'Not on sale'),
        sortBy: (gpu) => gpu.price,
        numeric: true,
      },
      {
        key: 'updated',
        label: 'Updated',
        cell: (gpu) => {
          const time = fromChainSeconds(gpu.updatedAt);
          return h('span', { title: formatDate(time) }, relativeTime(time));
        },
        sortBy: (gpu) => gpu.updatedAt,
        numeric: true,
      },
      {
        key: 'history',
        label: '30 days',
        cell: (gpu) => {
          const points = history.get(gpu.id) ?? [];
          return points.length > 1
            ? smallLine(points)
            : h('span', { class: 'dim small' }, 'No history yet');
        },
      },
      { key: 'compare', label: 'Compare', cell: compareBox },
    ],
    rows: gpus,
    empty: nothing.element,
  });
  const comparison = h('div', { class: 'compare flow', hidden: true });
  const element = h('div', { class: 'flow' }, prices.element, comparison);

  /** @param {Gpu} gpu */
  function compareBox(gpu) {
    const isOn = chosen.includes(gpu.id);
    const input = h('input', {
      type: 'checkbox',
      class: 'checkbox-input',
      checked: isOn,
      disabled: !isOn && chosen.length >= MOST_COMPARED,
      'aria-label': `Compare ${gpu.name}`,
      'data-key': `compare-${gpu.id}`,
      onChange: () => {
        chosen = isOn ? chosen.filter((id) => id !== gpu.id) : [...chosen, gpu.id];
        draw();
        /** @type {HTMLElement | null} */ (
          element.querySelector(`[data-key="compare-${gpu.id}"]`)
        )?.focus({ preventScroll: true });
      },
    });
    return h('label', { class: 'compare-box' }, input);
  }

  function drawComparison() {
    const models = chosen.flatMap((id) => gpus.find((gpu) => gpu.id === id) ?? []);
    comparison.hidden = models.length === 0;
    if (models.length === 0) return;
    if (models.length === 1) {
      comparison.replaceChildren(
        h('p', { class: 'dim' }, `Choose one or two more to compare them with ${models[0].name}.`),
      );
      return;
    }
    /** @type {[string, (gpu: Gpu) => string][]} */
    const facts = [
      ['Memory', memoryText],
      ['Per hour', (gpu) => formatUsdg(gpu.price)],
      [
        'Per GB of memory, for an hour',
        (gpu) => {
          const memory = memoryOf(gpu);
          return memory === null
            ? 'Not known'
            : formatUsdg(gpu.price / BigInt(memory), { digits: 4 });
        },
      ],
      [
        `${COMPARED_HOURS} hours, used within 30 days`,
        (gpu) => formatUsdg(quoteMinutes(gpu.price, COMPARED_HOURS * 60, 0)),
      ],
    ];
    comparison.replaceChildren(
      h('h3', null, 'Side by side'),
      table({
        caption: 'Chosen models side by side',
        columns: [
          { key: 'fact', label: 'What', cell: ([label]) => label },
          ...models.map((gpu) => ({
            key: String(gpu.id),
            label: gpu.name,
            numeric: true,
            cell: (/** @type {[string, (gpu: Gpu) => string]} */ [, value]) => value(gpu),
          })),
        ],
        rows: facts,
      }).element,
      ...models
        .filter(({ id }) => (history.get(id)?.length ?? 0) > 1)
        .map(
          ({ id, name }) =>
            sparkline({
              title: `${name}, price of an hour`,
              points: history.get(id) ?? [],
              format: (/** @type {bigint} */ value) => formatUsdg(value),
            }).element,
        ),
    );
  }

  function draw() {
    chosen = chosen.filter((id) => gpus.some((gpu) => gpu.id === id));
    prices.update({ rows: gpus });
    drawComparison();
  }

  return {
    element,
    /** @param {{ gpus: Gpu[] }} next */
    update(next) {
      ({ gpus } = next);
      nothing.update({
        title: 'No prices published',
        text: 'Each GPU appears here with its price for an hour and the time of the last update. Buying stops when a price is older than 24 hours.',
      });
      draw();
    },
    /** @param {PriceHistory} next */
    setHistory(next) {
      history = next;
      draw();
    },
    fail() {
      nothing.update({
        title: 'The prices could not be read',
        text: 'The network does not answer. We keep trying by ourselves.',
      });
    },
  };
}
