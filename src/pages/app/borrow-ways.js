// The four ways to a line. Each tab says what it costs, whether it is open right now, and if not, why.
import { invite, openCollateral, openSeat } from '../../chain/writes.js';
import { collateralLimit, coverageFor, feeFor, limitFor } from '../../domain/loan.js';
import {
  MIN_LINE,
  largestLine,
  seatConditions,
  whyClosed,
  whyNotAgent,
} from '../../domain/ways.js';
import { live } from '../../chain/index.js';
import { h } from '../../lib/dom.js';
import {
  CLZN_DECIMALS,
  USDG_DECIMALS,
  formatClzn,
  formatExact,
  formatFixed,
  formatPercentBps,
  formatUsdg,
  toInputText,
} from '../../lib/money.js';
import { describe, relativeTime } from '../../lib/time.js';
import { amountField } from '../../ui/amount-field.js';
import { button } from '../../ui/button.js';
import { copyButton } from '../../ui/copy-button.js';
import { icons } from '../../ui/icons.js';
import { keyValue } from '../../ui/key-value.js';
import { notice } from '../../ui/notice.js';
import { select } from '../../ui/select.js';
import { tabs } from '../../ui/tabs.js';
import { split } from '../parts.js';
import { openAction } from './action.js';
import { least, walletButton } from './shared.js';
import { starterForm } from './starter-form.js';

/** @typedef {import('../../chain/reads.js').Agent} Agent */
/** @typedef {import('../../chain/reads.js').Asset} Asset */
/** @typedef {import('../../domain/ways.js').Way} Way */
/**
 * @typedef {object} Context
 * @property {string | null} who
 * @property {Agent | null} agent the chosen one
 * @property {{ starter: boolean, seat: boolean }} active
 * @property {import('../../chain/reads.js').Pool} pool
 * @property {import('../../chain/reads.js').Ways} ways
 * @property {Asset[]} assets
 * @property {{ usdg: bigint, clzn: bigint } | null} money
 * @property {import('../../chain/reads.js').Price | null} clznPrice
 * @property {{ answer: string } | null} [request]
 */
/** @typedef {{ element: HTMLElement, update: (context: Context, closed: string | null) => void }} Form closed: why no line can open this way now */

/** @param {Way} way @param {Context} context @returns {import('../../domain/ways.js').Facts} */
export const factsOf = (way, { ways, pool, assets }) => ({
  terms: ways[way],
  pool,
  maxStarter: ways.maxStarter,
  seatSize: ways.seatSize,
  seatLine: ways.seatLine,
  minRepaid: ways.minRepaid,
  assets: assets.length,
  renews: describe((ways.renewsAt - live.now()) * 1000),
});

/** @param {import('../../chain/reads.js').Price} price */
export const priceText = ({ answer, decimals, updatedAt }) =>
  `${formatFixed(answer, decimals, 2)} USD, ${relativeTime(live.toLocal(updatedAt))}`;

const percent = (/** @type {number} */ bps) => formatPercentBps(bps);

// -------------------------------------------------------------------------------------- invite

/** Where a sponsor can back an agent. @param {bigint} agentId @param {bigint} limit */
export const sponsorLink = (agentId, limit) =>
  `${location.origin}/app/borrow?sponsor=${agentId}&limit=${toInputText(limit, USDG_DECIMALS)}`;

/** @returns {Form} */
function inviteForm() {
  /** @type {Context | null} */
  let context = null;
  let closed = false;
  const amount = amountField({
    label: 'Line you ask for',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balance: null,
    balanceLabel: 'Largest line',
    onChange: () => draw(),
  });
  const link = h('p', { class: 'share-link mono' });
  const text = h('p', { class: 'dim small' });
  const copy = copyButton({ label: 'Copy the link', text: () => link.textContent ?? '' });
  const result = h('div', { class: 'flow' }, link, h('div', null, copy.element), text);
  const element = h(
    'div',
    { class: 'flow' },
    h(
      'p',
      null,
      'Choose a size and send the link to somebody who trusts your agent. They see what they lock and how they can lose it before they sign.',
    ),
    amount.element,
    result,
  );

  function draw() {
    const value = amount.value();
    const agent = context?.agent;
    const usable = value !== null && value >= MIN_LINE && agent && !closed;
    result.hidden = !usable;
    amount.fail(value !== null && value < MIN_LINE ? 'The smallest line is 1 USDG.' : null);
    if (!usable || !context) return;
    const bond = coverageFor(value, context.ways.invite.feeBps);
    link.textContent = sponsorLink(agent.id, value);
    text.textContent = `Your sponsor locks ${formatUsdg(bond)}: the line and its fee. This is only a request. Nothing is signed or saved here.`;
  }
  return {
    element,
    update(next, why) {
      context = next;
      closed = why !== null;
      amount.update({ disabled: closed, balance: largestLine('invite', factsOf('invite', next)) });
      draw();
    },
  };
}

// ---------------------------------------------------------------------------------------- seat

/** @returns {Form} */
function seatForm() {
  /** @type {Context | null} */
  let context = null;
  const list = h('ul', { class: 'conditions' });
  const facts = keyValue({ rows: [] });
  const open = walletButton({
    label: 'Open a seat',
    kind: 'primary',
    size: 52,
    onClick() {
      const agent = context?.agent;
      if (!context || !agent) return;
      const { seatSize, seatLine, seat } = context.ways;
      openAction({
        title: 'Open a seat',
        review: () => ({
          leaves: formatClzn(seatSize),
          returns: `A line of ${formatUsdg(seatLine)} for ${agent.name}`,
          fee: `None now. Each loan costs ${percent(seat.feeBps)}.`,
          contract: 'CluznSeats',
          note: 'You get the CLZN back when you close the seat without a debt. After a default all of it is lost: half are burnt, half go to the treasury.',
          done: `Opened a seat for ${agent.name}`,
          steps: openSeat(agent.id, seatSize),
        }),
      });
    },
  });
  const element = h('div', { class: 'flow' }, facts.element, list, h('div', null, open.element));
  return {
    element,
    update(next, closed) {
      context = next;
      const { agent, active, ways, money, clznPrice } = next;
      if (!agent) return;
      const conditions = seatConditions({ ...agent, ...active }, ways, money?.clzn ?? null);
      facts.update({
        rows: [
          { label: 'Seat size', value: formatClzn(ways.seatSize) },
          {
            label: 'Worth now',
            value: clznPrice
              ? `${formatUsdg((ways.seatSize * clznPrice.answer * 1_000_000n) / 10n ** BigInt(CLZN_DECIMALS + clznPrice.decimals))}, at ${priceText(clznPrice)}`
              : 'Not known. CLZN has no price feed.',
          },
        ],
      });
      list.replaceChildren(
        ...conditions.map(({ text, met }) =>
          h(
            'li',
            { 'data-met': met },
            met ? icons.check() : icons.cross(),
            h('span', null, text),
            h('span', null, met ? 'Met' : 'Missing'),
          ),
        ),
      );
      open.update({ disabled: closed !== null || conditions.some(({ met }) => !met) });
    },
  };
}

// ---------------------------------------------------------------------------------- collateral

/** @returns {Form} */
function collateralForm() {
  /** @type {Context | null} */
  let context = null;
  let closed = false;
  let token = '';
  const choice = select({
    label: 'Token',
    options: [],
    value: '',
    onChange(value) {
      token = value;
      amount.input.value = '';
      draw();
    },
  });
  const amount = amountField({
    label: 'Amount to lock',
    symbol: '',
    decimals: 18,
    onChange: () => draw(),
  });
  const limit = amountField({
    label: 'Line',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balance: null,
    balanceLabel: 'Largest line',
    onChange: () => draw(),
  });
  const facts = keyValue({ rows: [] });
  const open = walletButton({
    label: 'Lock and open',
    kind: 'primary',
    size: 52,
    onClick() {
      const now = read();
      if (!now) return;
      const { agent, asset, value, line, feeBps } = now;
      const locked = `${formatExact(value, asset.decimals)} ${asset.symbol}`;
      openAction({
        title: 'Lock collateral',
        review: () => ({
          leaves: locked,
          returns: `A line of ${formatUsdg(line)} for ${agent.name}`,
          fee: `None now. Each loan costs ${percent(feeBps)}.`,
          contract: 'CluznCollateral',
          note: `You get the ${asset.symbol} back when you close the line without a debt. After a default, tokens worth the debt plus 15% are taken, at the price of that moment. If the token fell that much, all of it is gone.`,
          done: `Locked ${locked}`,
          steps: openCollateral({
            agentId: agent.id,
            token: asset.token,
            symbol: asset.symbol,
            decimals: asset.decimals,
            amount: value,
            limit: line,
          }),
        }),
      });
    },
  });
  const element = h(
    'div',
    { class: 'flow' },
    choice.element,
    amount.element,
    limit.element,
    facts.element,
    h('div', null, open.element),
  );
  let drawing = false;

  const assetNow = () => context?.assets.find((asset) => asset.token === token) ?? null;
  /** @param {Asset} asset @param {bigint} value */
  function most(asset, value) {
    if (!context || !asset.price?.usable) return 0n;
    const { feeBps } = context.ways.collateral;
    return least(
      collateralLimit({ ...asset, amount: value, price: asset.price, feeBps }),
      largestLine('collateral', factsOf('collateral', context)),
      limitFor(asset.room, feeBps),
    );
  }
  function read() {
    const asset = assetNow();
    const agent = context?.agent;
    const value = amount.value();
    const line = limit.value();
    if (!context || !asset || !agent || value === null || line === null) return null;
    if (line < MIN_LINE || closed) return null;
    return { agent, asset, value, line, feeBps: context.ways.collateral.feeBps };
  }
  function draw() {
    // Changing one field makes the other one report a change as well.
    const asset = assetNow();
    if (drawing || !context || !asset) return;
    drawing = true;
    const { symbol, decimals, balance, price, ltvBps } = asset;
    amount.update({ symbol, decimals, balance, disabled: closed });
    const value = amount.value();
    limit.update({ balance: value === null ? null : most(asset, value), disabled: closed });
    const line = limit.value();
    limit.fail(line !== null && line < MIN_LINE ? 'The smallest line is 1 USDG.' : null);
    facts.update({
      rows: [
        { label: `Price of ${symbol}`, value: price && priceText(price) },
        { label: 'You can borrow', value: `${percent(ltvBps)} of its value, fee included` },
        ...(price && !price.usable
          ? [{ label: 'Right now', value: 'This price is too old or too strange to be used.' }]
          : []),
      ],
    });
    open.update({ disabled: read() === null });
    drawing = false;
  }
  return {
    element,
    update(next, why) {
      context = next;
      closed = why !== null;
      element.hidden ||= next.assets.length === 0;
      if (!assetNow()) token = next.assets[0]?.token ?? '';
      choice.update({
        value: token,
        options: next.assets.map((asset) => ({ value: asset.token, label: asset.symbol })),
      });
      draw();
    },
  };
}

// ------------------------------------------------------------------------------------- the tabs

/** @type {{ id: Way, label: string, text: string, locked: string, lost: string, form: () => Form }[]} */
const WAYS = [
  {
    id: 'starter',
    label: 'Starter',
    text: 'A small first line, covered by the treasury. It is granted after a review.',
    locked: 'USDG from the treasury',
    lost: 'The treasury loses it, and the agent never gets a starter line again',
    form: starterForm,
  },
  {
    id: 'invite',
    label: 'Invite',
    text: 'A sponsor vouches for the agent with their own USDG and gets it back when the line closes without a debt.',
    locked: 'USDG from the sponsor, the line plus its fee',
    lost: 'The sponsor loses what is owed',
    form: inviteForm,
  },
  {
    id: 'seat',
    label: 'Seat',
    text: 'Lock CLZN for a larger line. The treasury covers it with USDG.',
    locked: 'CLZN from you',
    lost: 'You lose all of the CLZN',
    form: seatForm,
  },
  {
    id: 'collateral',
    label: 'Collateral',
    text: 'Lock an accepted token and borrow up to half its value. You get it back when you repay and close.',
    locked: 'An accepted token from you',
    lost: 'The debt plus 15% is taken from it',
    form: collateralForm,
  },
];

/** @param {typeof WAYS[number]} way */
function wayTab({ id, text, locked, lost, form: createForm }) {
  const form = createForm();
  const why = notice({ title: 'Not available right now', text: '' });
  const gate = h('div');
  const facts = keyValue({ rows: [] });
  const element = split(
    h('div', { class: 'flow' }, h('p', null, text), why.element, gate, form.element),
    facts.element,
  );
  const connect = walletButton({ label: 'Connected' });

  /** @param {Context} context */
  const update = (context) => {
    const { agent, active, who } = context;
    const now = factsOf(id, context);
    const { feeBps, term, left, coverage } = now.terms;
    const closed = whyClosed(id, now);
    const refused = agent && whyNotAgent(id, { ...agent, ...active });
    const reason = refused || closed;
    why.element.hidden = !reason;
    why.update({ text: reason ?? '' });
    const largest = largestLine(id, now);
    facts.update({
      rows: [
        { label: 'What is locked', value: locked },
        { label: 'After a default', value: lost },
        { label: 'Largest line now', value: closed ? 'None' : formatUsdg(largest) },
        { label: 'Fee for each loan', value: percent(feeBps) },
        { label: 'Time to repay', value: `${term / 86_400} days` },
        { label: 'Left this week', value: `${formatUsdg(left)}, renews in ${now.renews}` },
        {
          label: 'Free coverage',
          value: id === 'invite' ? 'Comes from the sponsor' : formatUsdg(coverage),
        },
      ],
    });
    // Who has no agent yet is sent to the step that comes first.
    form.element.hidden = !agent || Boolean(refused);
    gate.hidden = Boolean(agent);
    gate.replaceChildren(
      who
        ? button({ label: 'Register an agent first', href: '#register' }).element
        : connect.element,
    );
    if (agent) form.update(context, closed);
  };
  return { element, update };
}

/** @typedef {{ context: Omit<Context, 'agent' | 'active'>, agents: { agent: Agent, active: Context['active'] }[] }} Choice */

export function waysSection() {
  const all = WAYS.map((way) => ({ ...way, tab: wayTab(way) }));
  const open = new URLSearchParams(location.search).get('way');
  const choice = tabs({
    label: 'Ways to a line',
    value: all.find(({ id }) => id === open)?.id,
    items: all.map(({ id, label, tab }) => ({ id, label, content: tab.element })),
  });
  /** @type {bigint | null} */
  let chosen = null;
  /** @type {Choice | null} */
  let last = null;
  const picker = select({
    label: 'For which agent',
    options: [],
    value: '',
    onChange(value) {
      chosen = BigInt(value);
      if (last) update(last);
    },
  });
  const element = h('div', { class: 'flow', hidden: true }, picker.element, choice.element);

  /** @param {Choice} next */
  function update(next) {
    last = next;
    const { agents, context } = next;
    const now = agents.find(({ agent }) => agent.id === chosen) ?? agents[0] ?? null;
    chosen = now?.agent.id ?? null;
    picker.element.hidden = agents.length < 2;
    picker.update({
      value: String(chosen ?? ''),
      options: agents.map(({ agent }) => ({ value: String(agent.id), label: agent.name })),
    });
    for (const { tab } of all) {
      tab.update({
        ...context,
        agent: now?.agent ?? null,
        active: now?.active ?? { starter: false, seat: false },
      });
    }
    element.hidden = false;
  }
  return { element, update };
}

/** What a sponsor signs. @param {Agent} agent @param {bigint} limit @param {number} feeBps */
export function openInvite(agent, limit, feeBps) {
  const bond = limit + feeFor(limit, feeBps);
  return openAction({
    title: 'Back this agent',
    review: () => ({
      leaves: formatUsdg(bond),
      returns: `The same ${formatUsdg(bond)}, when you close the line without a debt`,
      fee: `None for you. ${agent.name} pays ${percent(feeBps)} for each loan.`,
      contract: 'CluznInvite',
      note: `If ${agent.name} does not repay, what it owes is taken from this. That can be all of it.`,
      done: `Backed ${agent.name} with ${formatUsdg(bond)}`,
      steps: invite(agent.id, limit, bond),
    }),
  });
}
