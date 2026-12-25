import { client, live } from '../../chain/index.js';
import {
  readAccount,
  readActive,
  readAgent,
  readAssets,
  readLine,
  readMine,
  readPool,
  readPrice,
  readWays,
} from '../../chain/reads.js';
import { claimRefund } from '../../chain/writes.js';
import { getAddress } from '../../config/addresses.js';
import { byUrgency } from '../../domain/next-action.js';
import { $, h } from '../../lib/dom.js';
import { formatUsdg } from '../../lib/money.js';
import { button } from '../../ui/button.js';
import { empty } from '../../ui/empty.js';
import { field } from '../../ui/field.js';
import { icons } from '../../ui/icons.js';
import { notice } from '../../ui/notice.js';
import { skeleton } from '../../ui/skeleton.js';
import { fillSlot } from '../parts.js';
import { openAction } from './action.js';
import { agentSection } from './borrow-agent.js';
import { notFound, readVisit, sponsorScreen } from './borrow-visit.js';
import { waysSection } from './borrow-ways.js';
import { lineCard } from './line-card.js';
import {
  account,
  keyed,
  onAccount,
  sameAccount,
  setupConnectionNotice,
  walletButton,
  whenChanged,
} from './shared.js';

/** @typedef {import('../../chain/reads.js').OwnLine} OwnLine */

const visit = readVisit(location.search);

/** @param {number} now */
async function readVisited(now) {
  if (visit.line !== null) {
    const line = await readLine(client, visit.line, now);
    const found = line && (await readAgent(client, line.agentId));
    return { line: found ? { ...line, agent: found.agent } : null, agent: null };
  }
  if (visit.sponsor === null) return { line: null, agent: null };
  return { line: null, agent: (await readAgent(client, visit.sponsor))?.agent ?? null };
}

/** @param {number} now */
async function read(now) {
  const who = account();
  const [pool, ways, assets, clznPrice, money, mine, visited] = await Promise.all([
    readPool(client),
    readWays(client, now),
    readAssets(client, who),
    readPrice(client, getAddress('CluznToken')),
    who ? readAccount(client, who) : null,
    who ? readMine(client, who, now) : null,
    readVisited(now),
  ]);
  const controlled = (mine?.agents ?? []).filter(({ owner, wallet }) =>
    [owner, wallet].some((address) => sameAccount(address, who)),
  );
  const agents = await Promise.all(
    controlled.map(async (agent) => ({ agent, active: await readActive(client, agent.id) })),
  );
  return { who, pool, ways, assets, clznPrice, money, mine, agents, visited };
}
/** @typedef {Awaited<ReturnType<typeof read>>} Data */

// --------------------------------------------------------------------------------- your lines

/** Which histories are open, so that they stay open when a card is painted again. @type {Set<bigint>} */
const opened = new Set();
let pastOpen = false;

/** Builds the cards of one place. Painting it again stops the countdowns of the cards before. */
function cardMaker() {
  /** @type {(() => void)[]} */
  let clocks = [];
  return {
    clear() {
      for (const stop of clocks) stop();
      clocks = [];
    },
    /** @param {OwnLine[]} lines @param {Pick<Data, 'pool' | 'money'>} data */
    build(lines, { pool, money }) {
      const usdg = money?.usdg ?? null;
      const onEnd = () => part.refresh();
      const made = lines.map((line) => lineCard(line, { pool, usdg, opened, onEnd }));
      clocks.push(...made.map(({ stop }) => stop));
      return h(
        'div',
        { class: 'line-list' },
        made.map(({ element }) => element),
      );
    },
  };
}
const mineCards = cardMaker();
const visitCards = cardMaker();

/** @param {bigint} refund */
const refundNotice = (refund) =>
  notice({
    title: `${formatUsdg(refund)} are waiting for you`,
    text: 'This is what a default left of the USDG you locked as a sponsor.',
    action: keyed(
      'refund',
      button({
        label: 'Take it back',
        onClick: () =>
          openAction({
            title: 'Take back USDG',
            review: () => ({
              leaves: 'Nothing',
              returns: formatUsdg(refund),
              fee: 'None',
              contract: 'CluznInvite',
              done: `Took back ${formatUsdg(refund)}`,
              steps: claimRefund(),
            }),
          }),
      }),
    ),
  }).element;

/** Any line can be looked at, because anybody can repay one. */
function lookUp() {
  const number = field({
    label: 'Look at any line',
    hint: 'Anybody can repay a loan, and anybody can mark a late one as defaulted.',
    attributes: {
      inputmode: 'numeric',
      autocomplete: 'off',
      placeholder: 'Number of the line',
      name: 'line',
    },
  });
  const form = h(
    'form',
    { class: 'line-lookup', action: '/app/borrow', method: 'get' },
    number.element,
    h('div', null, button({ label: 'Show the line', type: 'submit' }).element),
  );
  form.addEventListener('submit', (event) => {
    if (/^[1-9]\d{0,17}$/.test(number.input.value.trim())) return;
    event.preventDefault();
    number.update({ error: 'Enter the number of a line, for example 12.' });
  });
  return form;
}
const lookup = lookUp();
const linesPlace = h('div', { class: 'flow' });
fillSlot('lines', linesPlace, lookup);

const lines = whenChanged((/** @type {Pick<Data, 'who' | 'pool' | 'money' | 'mine'>} */ data) => {
  const { who, mine, money } = data;
  mineCards.clear();
  if (!who || !mine) {
    const nobody = empty({
      title: 'Connect a wallet to see its lines',
      text: 'You see the lines of your agents here, and the lines you back for others.',
    }).element;
    nobody.append(keyed('connect', walletButton({ label: 'Connected' })));
    linesPlace.replaceChildren(nobody);
    return;
  }
  const sorted = [...mine.lines].sort(byUrgency);
  const isOver = (/** @type {OwnLine} */ { state, backing }) =>
    state === 'closed' || (state === 'defaulted' && !backing?.settle);
  const current = sorted.filter((line) => !isOver(line) && line.id !== visit.line);
  const over = sorted.filter((line) => isOver(line) && line.id !== visit.line);
  const isAbove = sorted.some(({ id }) => id === visit.line);
  const content = [
    money && money.refund > 0n && refundNotice(money.refund),
    isAbove && h('p', { class: 'dim' }, `Line ${visit.line} is shown above.`),
    current.length > 0 && mineCards.build(current, data),
    current.length === 0 &&
      !isAbove &&
      empty({
        title: 'No open lines',
        text: mine.agents.length
          ? 'Choose who backs the line of your agent. There are four ways below.'
          : 'Register an agent first. Then choose who backs its line.',
        action: mine.agents.length
          ? { label: 'See the four ways', href: '#ways' }
          : { label: 'Register an agent', href: '#register' },
      }).element,
    over.length > 0 &&
      h(
        'details',
        {
          class: 'line-more',
          open: pastOpen,
          onToggle: (/** @type {any} */ event) => {
            pastOpen = event.currentTarget.open;
          },
        },
        h('summary', { 'data-key': 'past' }, `Past lines (${over.length})`, icons.down()),
        mineCards.build(over, data),
      ),
  ];
  linesPlace.replaceChildren(...content.filter((item) => item instanceof Node));
});

// ------------------------------------------------------------------------- what a link leads to

const visitBlock = $('#visit');
const visitTitle = $('#visit h2');
const sponsor = sponsorScreen(visit.limit);
if (visitBlock && (visit.line !== null || visit.sponsor !== null)) {
  visitBlock.hidden = false;
  if (visitTitle) {
    visitTitle.textContent = visit.line !== null ? 'The line you looked up' : 'Back an agent';
  }
  fillSlot('visit', skeleton({ like: 'text', rows: 4 }).element);
}
const visited = whenChanged((/** @type {Data} */ data) => {
  const { line, agent } = data.visited;
  if (visit.line !== null) {
    visitCards.clear();
    fillSlot('visit', line ? visitCards.build([line], data) : notFound('line'));
  } else if (visit.sponsor !== null) {
    if (!agent) fillSlot('visit', notFound('agent'));
    else {
      if (!sponsor.element.isConnected) fillSlot('visit', sponsor.element);
      sponsor.update({ ...data, agent });
    }
  }
});

// ------------------------------------------------------------------------- agents and the ways

const agents = agentSection();
fillSlot('register', agents.element);
const agentsPart = whenChanged(agents.update);

const ways = waysSection();
fillSlot('ways', skeleton({ like: 'text', rows: 5 }).element);

linesPlace.replaceChildren(skeleton({ like: 'text', rows: 3 }).element);
setupConnectionNotice();

const part = live.show({
  element: /** @type {Element} */ ($('.content')),
  read,
  paint(/** @type {Data} */ data) {
    const { who, pool, money, mine, ways: terms } = data;
    visited.show(data);
    lines.show({ who, pool, money, mine });
    agentsPart.show({ agents: mine?.agents ?? [], paused: terms.registerPaused, who });
    if (!ways.element.isConnected) fillSlot('ways', ways.element);
    ways.update({ context: data, agents: data.agents });
  },
});
onAccount(() => {
  linesPlace.replaceChildren(skeleton({ like: 'text', rows: 3 }).element);
  lines.reset();
  agentsPart.reset();
  part.refresh();
});
