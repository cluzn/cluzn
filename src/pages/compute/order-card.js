// One order: the minutes, how long they are valid, and what a refund pays.
import { refundOrder } from '../../chain/writes.js';
import { formatMinutes, refundOf } from '../../domain/compute.js';
import { h } from '../../lib/dom.js';
import { formatPercentBps, formatUsdg } from '../../lib/money.js';
import { formatDate, fromChainSeconds } from '../../lib/time.js';
import { keyValue } from '../../ui/key-value.js';
import { openAction } from '../app/action.js';
import { keyed, walletButton } from '../app/shared.js';
import { minutesMeter } from './minutes-meter.js';
import { openStart } from './start-form.js';

/** @typedef {import('../../chain/desk.js').Order & { gpuName: string }} Order */

/** @param {Order} order @param {number} feeBps */
function openRefund(order, feeBps) {
  const { back, fee } = refundOf(order, feeBps);
  openAction({
    title: 'Refund the order',
    danger: true,
    review: () => ({
      leaves: 'Nothing',
      returns: formatUsdg(back),
      fee: `${formatUsdg(fee)}, ${formatPercentBps(feeBps)} of what is left`,
      contract: 'CluznCompute',
      note: `Order ${order.id} is closed, and the ${formatMinutes(order.minutes.left)} that are left in it are gone.`,
      done: `Refunded ${formatUsdg(back)}`,
      steps: refundOrder(order.id),
    }),
  });
}

/**
 * @param {Order} order one that is not closed
 * @param {{ now: number, refundFeeBps: number, paused: boolean, waiting: string }} context
 */
export function orderCard(order, { now, refundFeeBps, paused, waiting }) {
  const { id, minutes, expiresAt, paid } = order;
  const isExpired = now >= expiresAt;
  const { back } = refundOf(order, refundFeeBps);
  const reason =
    minutes.held > 0
      ? 'A refund is possible once no machine holds minutes of this order.'
      : isExpired
        ? 'These minutes have expired. You can still take back what they cost.'
        : paused
          ? 'New machines are paused right now. A refund stays possible.'
          : null;
  return h(
    'article',
    { class: 'line-card', 'aria-label': `Order ${id}` },
    h(
      'header',
      { class: 'line-head' },
      h('h3', null, `Order ${id}`),
      h('p', { class: 'dim' }, `${formatMinutes(minutes.total)} of ${order.gpuName}`),
    ),
    minutesMeter(minutes),
    keyValue({
      rows: [
        { label: 'Paid', value: formatUsdg(paid) },
        {
          label: isExpired ? 'Expired' : 'Use them before',
          value: formatDate(fromChainSeconds(expiresAt)),
        },
        {
          label: `Refund today, minus ${formatPercentBps(refundFeeBps)}`,
          value: formatUsdg(back),
        },
      ],
    }).element,
    reason && h('p', { class: 'line-note' }, reason),
    h(
      'div',
      { class: 'line-actions' },
      keyed(
        `start-${id}`,
        walletButton({
          label: 'Start a machine',
          kind: 'primary',
          disabled: isExpired || paused || minutes.left === 0,
          onClick: () => openStart({ order, gpuName: order.gpuName, waiting }),
        }),
      ),
      keyed(
        `refund-${id}`,
        walletButton({
          label: 'Refund the order',
          disabled: minutes.held > 0,
          onClick: () => openRefund(order, refundFeeBps),
        }),
      ),
    ),
  );
}
