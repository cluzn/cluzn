// The price of a share over time, from our own records.
import { FEWEST_DAYS, realisedYield } from '../../domain/yield.js';
import { h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { formatFixed, formatUsdg } from '../../lib/money.js';
import { formatDay } from '../../lib/time.js';
import { sparkline } from '../../ui/chart.js';
import { skeleton } from '../../ui/skeleton.js';
import { fillSlot } from '../parts.js';

/** @typedef {import('../../domain/yield.js').DayPrice} DayPrice */

const dayText = (/** @type {string} */ day) => formatDay(Date.parse(`${day}T12:00`));

/** @param {DayPrice[]} days */
export function yieldText(days) {
  const result = realisedYield(days);
  if (!result) {
    const so =
      days.length === 0
        ? 'There are none yet'
        : `So far there ${days.length === 1 ? 'is 1' : `are ${days.length}`}`;
    return `What lenders earned is shown here after ${FEWEST_DAYS} days of records. ${so}.`;
  }
  const { percent, from, to } = result;
  return `Lenders earned ${formatFixed(percent, 6, 2)}% in the ${result.days} days from ${dayText(from)} to ${dayText(to)}. That is the past. It says nothing certain about the future.`;
}

export async function setupHistory() {
  fillSlot('history', skeleton({ like: 'text', rows: 3 }).element);
  /** @type {DayPrice[]} */
  let days = [];
  let emptyText = 'The first price is recorded on the first full day. Nothing is drawn until then.';
  try {
    ({ days } = await api('/api/public/pool/history?days=365'));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    fillSlot(
      'history',
      h('p', { class: 'dim' }, `The history could not be read. ${error.message}`),
    );
    return;
  }
  if (days.length === 1) emptyText = 'One day is recorded so far. A line needs two.';
  fillSlot(
    'history',
    sparkline({
      title: 'Price of one share',
      points: days.map(({ day, sharePrice }) => ({
        label: dayText(day),
        value: BigInt(sharePrice),
      })),
      format: (/** @type {bigint} */ value) => formatUsdg(value, { digits: 6 }),
      emptyText,
    }).element,
    h('p', { class: 'dim' }, yieldText(days)),
  );
}
