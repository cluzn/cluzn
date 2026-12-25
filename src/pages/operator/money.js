// What stands behind the lines, and the fees on their way to the stakers.
import { distribute, sweepFees, sweepRevenue } from '../../chain/writes.js';
import { h } from '../../lib/dom.js';
import { formatPercentBps, formatUsdg } from '../../lib/money.js';
import { formatDate, fromChainSeconds } from '../../lib/time.js';
import { button } from '../../ui/button.js';
import { icons } from '../../ui/icons.js';
import { table } from '../../ui/table.js';
import { openAction } from '../app/action.js';
import { WAY_NAMES } from '../app/line-card.js';
import { keyed } from '../app/shared.js';
import { writeDown } from './console-api.js';

/** @typedef {import('../../chain/desk.js').Treasury} Treasury */
/** @typedef {Treasury['backing'][number]} Backing */

/** Below this share of free coverage it is time to add more. */
export const LOW_BPS = 2_000;

/**
 * How much of the coverage is still free.
 *
 * @param {Pick<Backing, 'free' | 'locked'>} backing
 * @returns {{ state: 'none' | 'low' | 'enough', freeBps: number }}
 */
export function coverageLeft({ free, locked }) {
  const all = free + locked;
  if (all === 0n) return { state: 'none', freeBps: 0 };
  const freeBps = Number((free * 10_000n) / all);
  return { state: freeBps < LOW_BPS ? 'low' : 'enough', freeBps };
}

/** @param {Backing} backing */
function coverageState(backing) {
  const { state, freeBps } = coverageLeft(backing);
  // A sponsor brings the coverage together with the line, so there is never any waiting here.
  if (backing.way === 'invite') return 'Comes with each sponsor';
  if (state === 'enough') return `${formatPercentBps(freeBps)} free`;
  return h(
    'span',
    { class: 'job-mark', 'data-state': 'stopping' },
    icons.warn(),
    state === 'none' ? 'Empty, no line can open' : `Low, ${formatPercentBps(freeBps)} free`,
  );
}

/** @param {Treasury} treasury */
export const coveragePart = ({ backing }) => [
  table({
    caption: 'Coverage of each way to a line',
    columns: [
      { key: 'way', label: 'Way', cell: (/** @type {Backing} */ { way }) => WAY_NAMES[way] },
      { key: 'free', label: 'Free', numeric: true, cell: ({ free }) => formatUsdg(free) },
      { key: 'locked', label: 'Locked', numeric: true, cell: ({ locked }) => formatUsdg(locked) },
      { key: 'state', label: 'State', cell: coverageState },
    ],
    rows: backing,
  }).element,
  h(
    'p',
    { class: 'dim small' },
    'A warning appears when less than 20% is free. The treasury adds coverage from its own wallet.',
  ),
];

/** Why nothing can be paid out right now, or null. @param {Treasury['router']} router @param {number} now seconds */
export function whyNotDistribute({ waiting, least, nextAt, paused }, now) {
  if (paused) return 'CluznRouter is paused.';
  if (waiting === 0n || waiting < least) {
    return `It pays out from ${formatUsdg(least)} on.`;
  }
  if (now < nextAt) return `The next one is possible at ${formatDate(fromChainSeconds(nextAt))}.`;
  return null;
}

/** @param {Treasury} treasury @param {{ now: number, reload: () => void }} context */
export function feesPart({ poolFees, revenue, router }, { now, reload }) {
  /** @param {string} title @param {string} returns @param {import('../../config/addresses.js').ContractName} contract @param {string} done @param {() => import('../../wallet/tx.js').Step[]} steps */
  const open = (title, returns, contract, done, steps) =>
    openAction({
      title,
      review: () => ({
        leaves: 'Nothing',
        returns,
        fee: 'None',
        contract,
        note: 'Anybody may send this. You only pay the network fee.',
        done,
        steps: steps(),
      }),
      afterwards: writeDown(reload),
    });
  const reason = whyNotDistribute(router, now);
  const rows = [
    {
      name: 'Loan fees in the pool',
      amount: poolFees,
      note: '',
      control: button({
        label: 'Move to the router',
        size: 36,
        disabled: poolFees === 0n,
        onClick: () =>
          open(
            'Move the loan fees',
            `${formatUsdg(poolFees)} go to CluznRouter`,
            'CluznPool',
            'Moved the loan fees',
            sweepFees,
          ),
      }),
    },
    {
      name: 'Revenue of the GPU desk',
      amount: revenue,
      note: '',
      control: button({
        label: 'Move to the router',
        size: 36,
        disabled: revenue === 0n,
        onClick: () =>
          open(
            'Move the GPU revenue',
            `${formatUsdg(revenue)} go to CluznRouter`,
            'CluznCompute',
            'Moved the GPU revenue',
            sweepRevenue,
          ),
      }),
    },
    {
      name: 'Waiting in the router',
      amount: router.waiting,
      note: reason ?? 'Half goes to stakers, the rest to the burn and the treasury.',
      control: button({
        label: 'Pay out',
        size: 36,
        disabled: reason !== null,
        onClick: () =>
          open(
            'Pay out the fees',
            `${formatUsdg(router.waiting)} go to stakers, the burn and the treasury`,
            'CluznRouter',
            'Paid out the fees',
            distribute,
          ),
      }),
    },
  ];
  return [
    table({
      caption: 'Fees that wait',
      columns: [
        {
          key: 'name',
          label: 'Where',
          cell: (/** @type {typeof rows[number]} */ { name }) => name,
        },
        { key: 'amount', label: 'Amount', numeric: true, cell: ({ amount }) => formatUsdg(amount) },
        {
          key: 'action',
          label: 'Next step',
          cell: ({ name, control }) => keyed(`fee-${name}`, control),
        },
      ],
      rows,
    }).element,
    h('p', { class: 'dim small' }, `Paying out: ${rows[2].note}`),
  ];
}
