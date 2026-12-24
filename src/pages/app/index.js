import './index.css';
import { client, live } from '../../chain/index.js';
import { readAccount, readMine, readMinutes, readPut } from '../../chain/reads.js';
import { byUrgency, hasNothing, nextAction } from '../../domain/next-action.js';
import { $, h } from '../../lib/dom.js';
import { formatClzn, formatUsdg } from '../../lib/money.js';
import { formatDate, fromChainSeconds } from '../../lib/time.js';
import { button } from '../../ui/button.js';
import { panel } from '../../ui/panel.js';
import { skeleton } from '../../ui/skeleton.js';
import { stat } from '../../ui/stat.js';
import { statusMark } from '../../ui/status-mark.js';
import { table } from '../../ui/table.js';
import { fillSlot } from '../parts.js';
import { account, onAccount, sameAccount, setupConnectionNotice, walletButton } from './shared.js';

/** @typedef {import('../../chain/reads.js').OwnLine} OwnLine */
/**
 * @typedef {object} Data
 * @property {import('../../chain/reads.js').Account} money
 * @property {bigint} put
 * @property {import('../../chain/reads.js').Mine} mine
 * @property {number} minutes
 */

const stats = {
  lent: stat({ label: 'Lent, worth now', value: null }),
  put: stat({ label: 'Lent, what you put in', value: null }),
  owed: stat({ label: 'Owed by your agents', value: null }),
  staked: stat({ label: 'CLZN staked', value: null }),
  rewards: stat({ label: 'USDG to claim', value: null }),
  minutes: stat({ label: 'GPU minutes left', value: null }),
};
const DOORS = [
  ['/app/lend', 'Lend USDG', 'Supply the pool and earn part of the fee on each loan.'],
  [
    '/app/borrow#register',
    'Register an agent',
    'Give your agent a name, a wallet and a public record.',
  ],
  ['/compute', 'Buy GPU time', 'Lock a price now and use the minutes later.'],
];
const doors = h(
  'ul',
  { class: 'doors', role: 'list' },
  DOORS.map(([href, name, text]) =>
    h('li', null, h('a', { href }, h('span', { class: 'door-name' }, name), h('span', null, text))),
  ),
);
const heading = $('#next h2');

/** @param {string} title @param {...Node} content */
function showNext(title, ...content) {
  if (heading) heading.textContent = title;
  fillSlot('next', ...content);
}

const lines = table({
  caption: 'Your lines, the next due date first',
  columns: [
    {
      key: 'line',
      label: 'Line',
      cell: (/** @type {OwnLine} */ { id, agent }) => `${id}, ${agent.name}`,
    },
    { key: 'state', label: 'State', cell: ({ state }) => statusMark({ state }).element },
    { key: 'debt', label: 'Debt', numeric: true, cell: ({ debt }) => formatUsdg(debt) },
    { key: 'limit', label: 'Limit', numeric: true, cell: ({ limit }) => formatUsdg(limit) },
    {
      key: 'due',
      label: 'Due',
      numeric: true,
      cell: ({ debt, dueAt }) => (debt > 0n ? formatDate(fromChainSeconds(dueAt)) : '–'),
    },
  ],
  rows: /** @type {OwnLine[]} */ ([]),
  href: ({ id }) => `/app/borrow?line=${id}`,
});
const linesBlock = h(
  'section',
  { class: 'block', id: 'lines', hidden: true },
  h('h2', { class: 'heading' }, 'Your lines'),
  lines.element,
);
$('#next')?.after(linesBlock);

/** @param {Data} data */
function paint({ money, put, mine, minutes }) {
  const isMine = (/** @type {OwnLine} */ { agent }) =>
    [agent.owner, agent.wallet].some((who) => sameAccount(who, money.account));
  const own = mine.lines.filter(isMine);
  const owed = own.reduce((sum, { debt }) => sum + debt, 0n);
  stats.lent.update({ value: formatUsdg(money.lent) });
  stats.put.update({ value: formatUsdg(money.lent > 0n && put > 0n ? put : 0n) });
  stats.owed.update({ value: formatUsdg(owed) });
  stats.staked.update({ value: formatClzn(money.staked) });
  stats.rewards.update({ value: formatUsdg(money.rewards) });
  stats.minutes.update({ value: new Intl.NumberFormat('en-US').format(minutes) });

  const running = mine.lines
    .filter(
      ({ state, backing }) => state !== 'closed' && (state !== 'defaulted' || backing?.settle),
    )
    .sort(byUrgency);
  linesBlock.hidden = running.length === 0;
  lines.update({ rows: running });

  const facts = {
    ...money,
    agents: mine.agents.map((agent) => ({
      ...agent,
      asked: sameAccount(agent.pendingWallet, money.account),
      signs: sameAccount(agent.wallet, money.account),
      borrowing: running.some(({ agentId }) => agentId === agent.id),
    })),
    lines: running.map((line) => ({ ...line, mine: isMine(line), agentName: line.agent.name })),
  };
  if (hasNothing(facts, minutes)) {
    showNext('Start with one of these', doors);
    return;
  }
  const next = nextAction(facts);
  if (!next) {
    showNext(
      'Nothing needs you right now',
      h('p', { class: 'dim' }, 'You can also do one of these.'),
      doors,
    );
    return;
  }
  showNext(
    'Your next step',
    panel({
      title: next.title,
      content: [
        h('p', null, next.text),
        h('div', null, button({ label: next.label, kind: 'primary', href: next.href }).element),
      ],
    }).element,
  );
}

function showVisitor() {
  for (const item of Object.values(stats)) item.update({ value: null });
  linesBlock.hidden = true;
  if (account()) {
    showNext('Your next step', skeleton({ like: 'text', rows: 2 }).element);
    return;
  }
  showNext(
    'Start with one of these',
    doors,
    h(
      'div',
      { class: 'flow' },
      h('p', { class: 'dim' }, 'Connect a wallet to see what it lends, borrows, stakes and holds.'),
      h('div', null, walletButton({ label: 'Connected' }).element),
    ),
  );
}

fillSlot(
  'totals',
  h(
    'div',
    { class: 'stats portfolio-stats' },
    Object.values(stats).map(({ element }) => element),
  ),
);
setupConnectionNotice();
showVisitor();

const part = live.show({
  element: /** @type {Element} */ ($('.content')),
  async read(now) {
    const who = account();
    if (!who) return null;
    const [money, put, mine] = await Promise.all([
      readAccount(client, who),
      readPut(client, who),
      readMine(client, who, now),
    ]);
    return { money, put, mine, minutes: await readMinutes(client, money.orderIds, now) };
  },
  paint(/** @type {Data | null} */ data) {
    if (data) paint(data);
  },
});
onAccount(() => {
  showVisitor();
  part.refresh();
});
