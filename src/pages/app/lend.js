import { client, live } from '../../chain/index.js';
import { readAccount, readPool, readPut } from '../../chain/reads.js';
import { lend, withdraw } from '../../chain/writes.js';
import { $, h } from '../../lib/dom.js';
import { USDG_DECIMALS, formatPercentBps, formatUsdg } from '../../lib/money.js';
import { amountField } from '../../ui/amount-field.js';
import { checkbox } from '../../ui/checkbox.js';
import { keyValue } from '../../ui/key-value.js';
import { meter } from '../../ui/meter.js';
import { panel } from '../../ui/panel.js';
import { segmented } from '../../ui/segmented.js';
import { stat } from '../../ui/stat.js';
import { fillSlot, split } from '../parts.js';
import { openAction } from './action.js';
import { setupHistory } from './lend-history.js';
import {
  account,
  least,
  onAccount,
  pausedNotice,
  setupConnectionNotice,
  walletButton,
} from './shared.js';

/** @typedef {{ pool: import('../../chain/reads.js').Pool, mine: import('../../chain/reads.js').Account | null, put: bigint | null }} Data */

const RISKS = [
  'The contracts have not been audited. A mistake in them could cost you everything you lend.',
  'A loan that is not repaid is covered by USDG that was locked before the loan was paid out. That protection is code, and code can fail.',
  'You can only take out what is not lent out at that moment. You may have to wait until loans are repaid.',
  'What you earn depends on the loans. Without loans there is nothing to earn.',
  'USDG comes from another company. If it loses its value or stops transfers, what you lend is hit too.',
];

/** @type {Data | null} */
let data = null;
let way = 'lend';
let accepted = false;

const amount = amountField({
  label: 'Amount',
  symbol: 'USDG',
  decimals: USDG_DECIMALS,
  onChange: () => draw(),
});
const facts = keyValue({ rows: [] });
const paused = h('div');
const limited = h('p', { class: 'small dim' });
const risks = h(
  'div',
  { class: 'flow' },
  h('h3', null, 'Before your first deposit'),
  h(
    'ul',
    { class: 'plain-list' },
    RISKS.map((text) => h('li', null, text)),
  ),
  checkbox({
    label: 'I have read this and know that I can lose what I lend.',
    onChange(checked) {
      accepted = checked;
      draw();
    },
  }).element,
);
const submit = walletButton({ label: 'Lend USDG', kind: 'primary', size: 52, onClick: review });
const choice = segmented({
  label: 'What to do',
  value: way,
  options: [
    { value: 'lend', label: 'Lend' },
    { value: 'withdraw', label: 'Withdraw' },
  ],
  onChange(value) {
    way = value;
    amount.input.value = '';
    draw();
  },
});
const form = panel({
  content: [choice.element, paused, amount.element, limited, facts.element, risks, submit.element],
});

const lentOut = meter({ label: 'Lent out', value: null, max: 10_000n });
const supplied = stat({ label: 'Supplied', value: null });
const borrowed = stat({ label: 'Lent out', value: null });
const unlocking = stat({ label: 'Fees still unlocking', value: null });
const price = stat({ label: 'Price of one share', value: null });
const pool = h(
  'div',
  { class: 'flow' },
  lentOut.element,
  h(
    'div',
    { class: 'stats pool-stats' },
    supplied.element,
    borrowed.element,
    unlocking.element,
    price.element,
  ),
  h(
    'p',
    { class: 'dim small' },
    'Fees unlock over three days, so that nobody can arrive just before a repayment and leave with what others earned.',
  ),
);

/** The most that can be entered, or null while it is not known. */
function most() {
  if (!data?.mine) return null;
  return way === 'lend' ? least(data.mine.usdg, data.pool.room) : data.mine.withdrawable;
}

/** One sentence about why the amount is limited, if it is. */
function limit() {
  if (!data) return '';
  const { pool: now, mine } = data;
  if (way === 'withdraw') {
    if (!mine || mine.withdrawable >= mine.lent - 1n) return '';
    return `You can take out ${formatUsdg(mine.withdrawable)} now, because the rest of your ${formatUsdg(mine.lent)} is lent out until loans are repaid.`;
  }
  if (now.paused || (mine && mine.usdg <= now.room)) return '';
  return now.room === 0n
    ? `The pool is full. It takes ${formatUsdg(now.depositCap)} at most for now.`
    : `The pool takes ${formatUsdg(now.room)} more. Its limit is ${formatUsdg(now.depositCap)} for now.`;
}

/** Puts everything on the form that depends on what was chosen. */
function draw() {
  const lending = way === 'lend';
  const mine = data?.mine ?? null;
  const stopped = lending && (data?.pool.paused ?? false);
  const first = lending && mine !== null && mine.shares === 0n;
  amount.update({
    balance: stopped ? null : most(),
    balanceLabel: lending ? 'You can lend' : 'You can withdraw',
    disabled: stopped,
  });
  paused.replaceChildren(
    ...(stopped
      ? [
          pausedNotice(
            'New deposits are',
            'What is already lent can still be withdrawn, and loans can still be repaid.',
          ),
        ]
      : []),
  );
  paused.hidden = !stopped;
  limited.textContent = limit();
  limited.hidden = limited.textContent === '';
  risks.hidden = !first || stopped;
  submit.update({
    label: lending ? 'Lend USDG' : 'Withdraw USDG',
    disabled: stopped || amount.value() === null || (first && !accepted),
  });
}

function review() {
  const value = amount.value();
  const mine = data?.mine;
  if (value === null || !mine) return;
  const text = formatUsdg(value);
  const clear = () => {
    amount.input.value = '';
  };
  if (way === 'lend') {
    openAction({
      title: 'Lend USDG',
      review: () => ({
        leaves: text,
        returns: `Shares of the pool worth ${text}`,
        fee: 'None',
        contract: 'CluznPool',
        note: 'You give the shares back whenever you want to withdraw, as far as the money is not lent out at that moment.',
        done: `Lent ${text}`,
        steps: lend(value),
      }),
    });
  } else {
    openAction({
      title: 'Withdraw USDG',
      review: () => ({
        leaves: `Shares of the pool worth ${text}`,
        returns: text,
        fee: 'None',
        contract: 'CluznPool',
        done: `Withdrew ${text}`,
        steps: withdraw(value, { everything: value === mine.lent }),
      }),
    });
  }
  clear();
  draw();
}

fillSlot('lend', split(form.element, pool));
setupConnectionNotice();
draw();

const part = live.show({
  element: /** @type {Element} */ ($('[data-slot="lend"]')),
  async read() {
    const who = account();
    const [now, mine, put] = await Promise.all([
      readPool(client),
      who ? readAccount(client, who) : null,
      who ? readPut(client, who) : null,
    ]);
    return { pool: now, mine, put };
  },
  paint(/** @type {Data} */ next) {
    data = next;
    const { pool: now, mine, put } = next;
    const gross = now.idle + now.principal;
    const used = gross === 0n ? 0n : (now.principal * 10_000n) / gross;
    lentOut.update({ value: used, text: formatPercentBps(used) });
    supplied.update({ value: formatUsdg(gross) });
    borrowed.update({ value: formatUsdg(now.principal) });
    unlocking.update({ value: formatUsdg(now.lockedProfit) });
    price.update({ value: formatUsdg(now.sharePrice, { digits: 6 }) });
    const share = mine && now.totalAssets > 0n ? (mine.lent * 10_000n) / now.totalAssets : 0n;
    facts.update({
      rows: mine
        ? [
            {
              label: 'You put in',
              value: put === null ? null : formatUsdg(mine.lent > 0n && put > 0n ? put : 0n),
            },
            { label: 'Worth now', value: formatUsdg(mine.lent) },
            { label: 'Your share of the pool', value: formatPercentBps(share) },
          ]
        : [],
    });
    facts.element.hidden = mine === null || mine.shares === 0n;
    draw();
  },
});
onAccount(() => {
  data = data && { ...data, mine: null, put: null };
  facts.element.hidden = true;
  draw();
  part.refresh();
});
setupHistory();
