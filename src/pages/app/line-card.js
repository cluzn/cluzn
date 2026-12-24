// One line with everything that can be done with it. What is shown depends on who looks at it.
import './line-card.css';
import { client, live } from '../../chain/index.js';
import { BACKERS } from '../../chain/contracts.js';
import { readHistory } from '../../chain/reads.js';
import { closeLine, draw, markDefault, repay, settle } from '../../chain/writes.js';
import { GRACE, drawable, feeFor } from '../../domain/loan.js';
import { h } from '../../lib/dom.js';
import {
  USDG_DECIMALS,
  formatFixed,
  formatPercentBps,
  formatUsdg,
  toInputText,
} from '../../lib/money.js';
import { countdown, describe, formatDate, fromChainSeconds } from '../../lib/time.js';
import { address } from '../../ui/address.js';
import { amountField } from '../../ui/amount-field.js';
import { icons } from '../../ui/icons.js';
import { keyValue } from '../../ui/key-value.js';
import { statusMark } from '../../ui/status-mark.js';
import { table } from '../../ui/table.js';
import { openAction } from './action.js';
import { account, keyed, least, sameAccount, walletButton } from './shared.js';

/** @typedef {import('../../chain/reads.js').OwnLine} Line */
/** @typedef {import('../../chain/reads.js').Pool} Pool */

const date = (/** @type {number} */ seconds) => formatDate(fromChainSeconds(seconds));
const DAYS = `${GRACE / 86_400} days`;
export const WAY_NAMES = {
  starter: 'Starter',
  invite: 'Invite',
  seat: 'Seat',
  collateral: 'Collateral',
};

/** @param {NonNullable<Line['backing']>} backing */
const backingText = ({ amount, decimals, symbol }) =>
  `${formatFixed(amount, decimals, decimals === 6 ? 2 : 4)} ${symbol}`;

/** What happens to the backing after a default. @param {Line['way']} way */
function lossText(way) {
  if (way === 'starter') return 'The treasury pays what is owed.';
  if (way === 'invite') {
    return 'What is owed is taken from the USDG of the sponsor. The sponsor can take back the rest.';
  }
  if (way === 'seat')
    return 'All CLZN of the seat are lost. Half are burnt, half go to the treasury.';
  return 'Tokens worth the debt plus 15% are taken from the collateral. The rest goes back.';
}

// ------------------------------------------------------------------------------------- actions

/** @param {Line} line @param {Pool} pool */
function openDraw(line, pool) {
  let refresh = () => {};
  const most = drawable({ ...pool, limit: line.limit });
  const amount = amountField({
    label: 'Amount',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balance: most,
    balanceLabel: 'You can draw',
    hint: 'A line takes one loan at a time. You can draw again after you repaid it.',
    onChange: () => refresh(),
  });
  ({ refresh } = openAction({
    title: 'Draw USDG',
    fields: [amount.element],
    review() {
      const value = amount.value();
      if (value === null) return null;
      const fee = feeFor(value, line.feeBps);
      return {
        leaves: 'Nothing now',
        returns: formatUsdg(value),
        fee: `${formatUsdg(fee)}, paid when you repay`,
        contract: 'CluznPool',
        note: `Repay ${formatUsdg(value + fee)} by ${date(live.now() + line.term)}. ${DAYS} later anybody can mark the loan as defaulted. ${lossText(line.way)}`,
        done: `Drew ${formatUsdg(value)}`,
        steps: draw(line.id, value),
      };
    },
  }));
}

/** @param {Line} line @param {bigint} usdg in the wallet */
function openRepay(line, usdg) {
  let refresh = () => {};
  const amount = amountField({
    label: 'Amount',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balance: least(line.debt, usdg),
    balanceLabel: 'You can repay',
    hint:
      usdg < line.debt
        ? `The debt is ${formatUsdg(line.debt)}. Your wallet has ${formatUsdg(usdg)}.`
        : 'The full debt is filled in. You can also pay a part.',
    onChange: () => refresh(),
  });
  if (usdg >= line.debt) amount.input.value = toInputText(line.debt, USDG_DECIMALS);
  amount.update();
  ({ refresh } = openAction({
    title: 'Repay USDG',
    fields: [amount.element],
    review() {
      const value = amount.value();
      if (value === null) return null;
      const rest = line.debt - value;
      return {
        leaves: formatUsdg(value),
        returns:
          rest === 0n
            ? `A line without debt for ${line.agent.name}`
            : `Less debt for ${line.agent.name}: ${formatUsdg(rest)} are left`,
        fee: line.fee > 0n ? `${formatUsdg(line.fee)}, already part of the debt` : 'Already paid',
        contract: 'CluznPool',
        note:
          rest === 0n
            ? 'Anybody can pay this. The USDG does not come back to whoever pays.'
            : 'The due date stays the same. The loan is only repaid when nothing is left.',
        done: `Repaid ${formatUsdg(value)}`,
        steps: repay(line.id, value),
      };
    },
  }));
}

/** @param {Line} line */
function openClose(line) {
  const { way, backing } = line;
  if (!backing || way === null || way === 'starter') return;
  openAction({
    title: 'Close the line',
    review: () => ({
      leaves: 'Nothing',
      returns: backingText(backing),
      fee: 'None',
      contract: BACKERS[way],
      note: `${line.agent.name} cannot draw from this line any more. A new one can be opened later.`,
      done: `Closed line ${line.id}`,
      steps: closeLine(way, line.id),
    }),
  });
}

/** @param {Line} line */
const openDefault = (line) =>
  openAction({
    title: 'Mark as defaulted',
    danger: true,
    review: () => ({
      leaves: 'Nothing',
      returns: 'Nothing. You only pay the network fee.',
      fee: 'None',
      contract: 'CluznPool',
      note: `The pool gets ${formatUsdg(line.debt)} from what was locked for this line. ${lossText(line.way)} The default stays on the public record of ${line.agent.name} forever.`,
      done: 'Marked as defaulted',
      steps: markDefault(line.id),
    }),
  });

/** @param {Line} line */
const openSettle = (line) =>
  openAction({
    title: 'Settle the collateral',
    review: () => ({
      leaves: 'Nothing',
      returns: 'Nothing. You only pay the network fee.',
      fee: 'None',
      contract: 'CluznCollateral',
      note: 'Tokens worth the debt plus 15% go to the treasury, at the price of this moment. The rest goes back to whoever locked them.',
      done: 'Settled the collateral',
      steps: settle(line.id),
    }),
  });

// ------------------------------------------------------------------------------------- history

/** @type {Record<string, (args: any) => [string, bigint | null]>} */
const EVENTS = {
  LineOpened: ({ limit }) => ['Line opened', limit],
  Drawn: ({ amount }) => ['Drawn', amount],
  Repaid: ({ amount }) => ['Paid back', amount],
  LoanCleared: ({ onTime }) => [onTime ? 'Loan repaid on time' : 'Loan repaid late', null],
  Defaulted: ({ owed }) => ['Defaulted', owed],
  LineClosed: () => ['Line closed', null],
};

/** Read only when somebody opens it, and again when the line changed. @param {Line} line @param {Set<bigint>} opened */
function history(line, opened) {
  const place = h('div', { class: 'line-history' });
  const load = async () => {
    place.replaceChildren(h('p', { class: 'dim small' }, 'Reading the history'));
    try {
      const rows = await readHistory(client, line.id);
      place.replaceChildren(
        table({
          caption: `History of line ${line.id}`,
          columns: [
            { key: 'what', label: 'What', cell: ({ name, args }) => EVENTS[name](args)[0] },
            {
              key: 'amount',
              label: 'Amount',
              numeric: true,
              cell: ({ name, args }) => {
                const amount = EVENTS[name](args)[1];
                return amount === null ? '–' : formatUsdg(amount);
              },
            },
            { key: 'time', label: 'When', numeric: true, cell: ({ time }) => date(time) },
            {
              key: 'hash',
              label: 'Transaction',
              numeric: true,
              cell: ({ hash }) => address({ value: hash, kind: 'transaction' }).element,
            },
          ],
          rows,
        }).element,
      );
    } catch (error) {
      console.warn('The history of a line could not be read', error);
      place.replaceChildren(
        h(
          'p',
          { class: 'dim small' },
          'The history could not be read. Close and open it to try again.',
        ),
      );
    }
  };
  const element = /** @type {HTMLDetailsElement} */ (
    h(
      'details',
      { class: 'line-more' },
      h('summary', { 'data-key': `history-${line.id}` }, 'History', icons.down()),
      place,
    )
  );
  element.addEventListener('toggle', () => {
    if (element.open) {
      opened.add(line.id);
      void load();
    } else opened.delete(line.id);
  });
  element.open = opened.has(line.id);
  return element;
}

// ---------------------------------------------------------------------------------------- card

/** The due date, and what is running out. @param {Line} line @param {() => void} onEnd @returns {{ row: import('../../ui/key-value.js').KeyValueRow[], stop: () => void }} */
function due({ state, dueAt }, onEnd) {
  const text = h('span');
  /** @param {string} label @param {number} until */
  const clock = (label, until) => ({
    row: [
      { label: 'Due', value: date(dueAt) },
      { label, value: text },
    ],
    stop: countdown(text, live.toLocal(until), { onEnd }),
  });
  if (state === 'drawn' || state === 'dueSoon') return clock('Time left', dueAt);
  if (state === 'grace') return clock('Grace period ends in', dueAt + GRACE);
  if (state === 'late') {
    const over = describe((live.now() - dueAt) * 1000);
    return { row: [{ label: 'Due', value: `${date(dueAt)}, ${over} ago` }], stop: () => {} };
  }
  return { row: [], stop: () => {} };
}

/** What the state means for whoever looks at the card. @param {Line} line @param {Pool} pool */
function explain(line, pool) {
  const { state, agent, way, backing } = line;
  if (state === 'grace') {
    return `The due date has passed. This loan no longer counts as repaid on time, but until the grace period ends nobody can mark it as defaulted.`;
  }
  if (state === 'late') {
    return `The grace period of ${DAYS} is over. Anybody can mark this loan as defaulted. Until somebody does, it can still be repaid.`;
  }
  if (state === 'defaulted') {
    return backing?.settle
      ? 'This loan was not repaid. The collateral still has to be settled, and anybody can do that.'
      : 'This loan was not repaid. The pool got its money from what was locked.';
  }
  if (state !== 'open') return null;
  if (pool.paused) return 'Drawing is paused right now. Repaying and closing stay open.';
  if (agent.blocked) return 'This agent is blocked, so it cannot draw.';
  if (!agent.active) return 'The owner switched this agent off, so it cannot draw.';
  if (drawable({ ...pool, limit: line.limit }) === 0n) {
    return 'The pool has nothing free to lend right now. Try again when a loan was repaid.';
  }
  if (!sameAccount(agent.wallet, account())) {
    return `Only the agent wallet can draw. It is ${agent.wallet.slice(0, 6)}…${agent.wallet.slice(-4)}.`;
  }
  return way === 'starter' ? 'The treasury can close this line while nothing is drawn.' : null;
}

/**
 * @param {Line} line
 * @param {{ pool: Pool, usdg: bigint | null, opened: Set<bigint>, onEnd: () => void }} context usdg: in the
 *   wallet of whoever looks. onEnd: a date has passed, so the line has to be read again.
 */
export function lineCard(line, { pool, usdg, opened, onEnd }) {
  const { id, state, agent, debt, backing, way } = line;
  const { row, stop } = due(line, onEnd);
  const who = account();
  const canDraw =
    state === 'open' &&
    !pool.paused &&
    agent.active &&
    !agent.blocked &&
    drawable({ ...pool, limit: line.limit }) > 0n;
  const isLate = state === 'late';
  /** @param {string} key @param {import('../../ui/button.js').ButtonProps} props */
  const act = (key, props) => keyed(`${key}-${id}`, walletButton(props));

  const actions = [
    sameAccount(agent.wallet, who) &&
      state === 'open' &&
      act('draw', {
        label: 'Draw USDG',
        kind: 'primary',
        disabled: !canDraw,
        onClick: () => openDraw(line, pool),
      }),
    debt > 0n &&
      act('repay', {
        label: 'Repay USDG',
        kind: 'primary',
        disabled: usdg === null || usdg === 0n,
        onClick: () => usdg !== null && openRepay(line, usdg),
      }),
    state === 'open' &&
      way !== 'starter' &&
      sameAccount(backing?.holder, who) &&
      act('close', { label: 'Close the line', onClick: () => openClose(line) }),
    isLate &&
      act('default', {
        label: 'Mark as defaulted',
        kind: 'danger',
        onClick: () => openDefault(line),
      }),
    backing?.settle &&
      act('settle', { label: 'Settle the collateral', onClick: () => openSettle(line) }),
  ].filter((item) => item instanceof Node);

  const said = explain(line, pool);
  const element = h(
    'article',
    { class: 'line-card', 'aria-label': `Line ${id}` },
    h(
      'header',
      { class: 'line-head' },
      h('h3', null, `Line ${id}`),
      h('p', { class: 'dim' }, `${agent.name}, agent ${agent.id}`),
      statusMark({ state }).element,
    ),
    keyValue({
      rows: [
        ...(debt > 0n ? [{ label: 'Debt', value: formatUsdg(debt) }] : []),
        { label: 'Limit', value: formatUsdg(line.limit) },
        ...row,
        {
          label: 'Fee and term',
          value: `${formatPercentBps(line.feeBps)} for ${line.term / 86_400} days`,
        },
        { label: 'Backed by', value: backedBy(line) },
      ],
    }).element,
    said && h('p', { class: 'line-note' }, said),
    debt > 0n &&
      usdg === 0n &&
      h('p', { class: 'line-note' }, 'Your wallet has no USDG to repay with.'),
    actions.length > 0 && h('div', { class: 'line-actions' }, actions),
    history(line, opened),
  );
  return { element, stop };
}

/** @param {Line} line */
function backedBy({ way, backing, state }) {
  const name = way ? WAY_NAMES[way] : 'Another contract';
  if (way === 'starter' && state !== 'closed' && state !== 'defaulted')
    return 'The treasury (Starter)';
  if (!backing) return name;
  const mine = sameAccount(backing.holder, account()) ? ' from you' : '';
  return `${backingText(backing)}${mine} (${name})`;
}
