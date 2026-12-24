// What a link leads to: a line somebody wants to look at, or an agent that asks for a sponsor.
import { largestLine, MIN_LINE, whyClosed, whyNotAgent } from '../../domain/ways.js';
import { GRACE, coverageFor, limitFor } from '../../domain/loan.js';
import { h } from '../../lib/dom.js';
import {
  USDG_DECIMALS,
  formatPercentBps,
  formatUsdg,
  parseUnitsSafe,
  toInputText,
} from '../../lib/money.js';
import { address } from '../../ui/address.js';
import { amountField } from '../../ui/amount-field.js';
import { empty } from '../../ui/empty.js';
import { keyValue } from '../../ui/key-value.js';
import { notice } from '../../ui/notice.js';
import { panel } from '../../ui/panel.js';
import { split } from '../parts.js';
import { factsOf, openInvite } from './borrow-ways.js';
import { least, sameAccount, walletButton } from './shared.js';

const ID = /^[1-9]\d{0,17}$/;

/** @param {string} search @returns {{ line: bigint | null, sponsor: bigint | null, limit: bigint | null }} */
export function readVisit(search) {
  const params = new URLSearchParams(search);
  const id = (/** @type {string} */ name) => {
    const text = params.get(name) ?? '';
    return ID.test(text) ? BigInt(text) : null;
  };
  const limit = parseUnitsSafe(params.get('limit') ?? '', USDG_DECIMALS);
  return { line: id('line'), sponsor: id('sponsor'), limit: limit.ok ? limit.value : null };
}

/** @param {string} what */
export const notFound = (what) =>
  empty({
    title: `There is no ${what} with this number`,
    text: 'Check the link, or ask whoever sent it to you.',
  }).element;

/** The screen of a sponsor. @param {bigint | null} wished the line the agent asked for */
export function sponsorScreen(wished) {
  /** @typedef {Pick<import('./borrow-ways.js').Context, 'who' | 'pool' | 'ways' | 'assets' | 'money'> & { agent: import('../../chain/reads.js').Agent }} Data */
  /** @type {Data | null} */
  let data = null;
  const amount = amountField({
    label: 'Line you back',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balance: null,
    balanceLabel: 'You can back',
    onChange: () => draw(),
  });
  if (wished !== null) amount.input.value = toInputText(wished, USDG_DECIMALS);
  const why = notice({ title: 'You cannot back this agent right now', text: '' });
  const facts = keyValue({ rows: [] });
  const person = h('div', { class: 'flow' });
  const back = walletButton({
    label: 'Back this agent',
    kind: 'primary',
    size: 52,
    onClick() {
      const value = amount.value();
      if (data && value !== null) openInvite(data.agent, value, data.ways.invite.feeBps);
    },
  });
  const risks = h('ul', { class: 'plain-list' });
  const element = split(
    panel({
      content: [
        why.element,
        amount.element,
        facts.element,
        h('h3', null, 'Before you lock it'),
        risks,
        back.element,
      ],
    }).element,
    person,
  );

  function draw() {
    if (!data) return;
    const { agent, money, who } = data;
    const now = factsOf('invite', /** @type {any} */ (data));
    const { feeBps, term } = now.terms;
    const reason =
      whyNotAgent('invite', { ...agent, starter: false, seat: false }) ?? whyClosed('invite', now);
    const largest = largestLine('invite', now);
    why.element.hidden = !reason;
    why.update({ text: reason ?? '' });
    amount.update({
      disabled: Boolean(reason),
      balance: money ? least(largest, limitFor(money.usdg, feeBps)) : largest,
      balanceLabel: money ? 'You can back' : 'Largest line',
    });
    const value = amount.value();
    const tooSmall = value !== null && value < MIN_LINE;
    amount.fail(tooSmall ? 'The smallest line is 1 USDG.' : null);
    const bond = value === null ? null : coverageFor(value, feeBps);
    facts.update({
      rows: [
        { label: 'You lock', value: bond === null ? '–' : formatUsdg(bond) },
        {
          label: 'That is',
          value:
            bond === null || value === null
              ? '–'
              : `${formatUsdg(value)} for the line, ${formatUsdg(bond - value)} for its fee`,
        },
        { label: 'You earn', value: 'Nothing' },
        ...(money ? [{ label: 'In your wallet', value: formatUsdg(money.usdg) }] : []),
      ],
    });
    risks.replaceChildren(
      ...[
        `How you can lose it: ${agent.name} borrows, does not repay within ${term / 86_400} days, and somebody marks the loan as defaulted ${GRACE / 86_400} days later. Then what is owed is taken from your USDG, up to all of it.`,
        'When it comes back: you can close the line whenever nothing is borrowed, and the whole amount returns to your wallet. While a loan is running you have to wait.',
        `${agent.name} can borrow again after each repayment, until you close the line.`,
        'After a default, what is left waits for you on this page.',
      ].map((text) => h('li', null, text)),
    );
    person.replaceChildren(
      h('h3', null, agent.name),
      h(
        'p',
        { class: 'dim' },
        'Anybody can register under any name. Make sure with the person who sent you the link that these addresses are theirs.',
      ),
      keyValue({
        rows: [
          { label: 'Agent', value: String(agent.id) },
          { label: 'Owner', value: address({ value: agent.owner }).element },
          { label: 'Signs for it', value: address({ value: agent.wallet }).element },
          { label: 'Counted loans', value: String(agent.repaid) },
          { label: 'Defaults', value: String(agent.defaults) },
          { label: 'Score', value: String(agent.score) },
          { label: 'Fee for each loan', value: `${formatPercentBps(feeBps)}, paid by the agent` },
        ],
      }).element,
      ...(sameAccount(agent.owner, who)
        ? [h('p', { class: 'line-note' }, 'This is your own agent. You can back it yourself.')]
        : []),
    );
    back.update({ disabled: Boolean(reason) || value === null || tooSmall });
  }
  return {
    element,
    update(/** @type {Data} */ next) {
      data = next;
      draw();
    },
  };
}
