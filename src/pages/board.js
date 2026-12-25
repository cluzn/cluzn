import './board/board.css';
import { h } from '../lib/dom.js';
import { ApiError } from '../lib/http.js';
import { formatUsdg } from '../lib/money.js';
import { formatDate, relativeTime } from '../lib/time.js';
import { button } from '../ui/button.js';
import { empty } from '../ui/empty.js';
import { field } from '../ui/field.js';
import { dotRow, light } from '../ui/meter.js';
import { notice } from '../ui/notice.js';
import { segmented } from '../ui/segmented.js';
import { select } from '../ui/select.js';
import { skeleton } from '../ui/skeleton.js';
import { table } from '../ui/table.js';
import { MAX_SCORE } from '../domain/score.js';
import { START, loadAgents, readQuery, writeQuery } from './board/agents.js';
import { fillSlot } from './parts.js';

/** @typedef {import('./board/agents.js').BoardAgent} BoardAgent */
/** @typedef {import('./board/agents.js').Query} Query */

/** How long somebody pauses before the search starts. */
const PAUSE = 300;

let query = readQuery(location.search);
let running = new AbortController();
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

/** The name of a stranger, kept apart so that it cannot turn around the text next to it. @param {string} name */
const named = (name) => h('bdi', null, name);
/** @param {BoardAgent} agent */
const linkTo = ({ id }) => `/agent?id=${id}`;
/** @param {BoardAgent} agent */
const last = ({ lastRepaidAt }) =>
  lastRepaidAt === null
    ? 'Never'
    : h('time', { title: formatDate(lastRepaidAt) }, relativeTime(lastRepaidAt));
/** @param {BoardAgent} agent */
const debt = (agent) => (agent.debt === 0n ? 'None' : formatUsdg(agent.debt));

/** The score as a number and ten dots, one for each hundred. @param {BoardAgent} agent */
function score(agent) {
  const { row, dots } = dotRow(10);
  light(dots, BigInt(agent.score), BigInt(MAX_SCORE));
  return h('span', { class: 'board-score' }, row, h('span', { class: 'mono' }, agent.score));
}

const agents = table(
  /** @type {import('../ui/table.js').TableProps<BoardAgent>} */ ({
    caption: 'Agents',
    href: linkTo,
    rows: [],
    sort: null,
    onSort: ({ key, direction }) =>
      change({
        sort: /** @type {Query['sort']} */ (key),
        order: direction === 'ascending' ? 'asc' : 'desc',
      }),
    columns: [
      {
        key: 'name',
        label: 'Agent',
        cell: (row) => h('span', { class: 'board-name' }, named(row.name)),
      },
      { key: 'rank', label: 'Rank', numeric: true, cell: (row) => String(row.rank ?? '–') },
      { key: 'score', label: 'Score', numeric: true, sorted: true, cell: score },
      {
        key: 'repaid',
        label: 'Loans repaid',
        numeric: true,
        sorted: true,
        cell: (row) => String(row.repaid),
      },
      {
        key: 'volume',
        label: 'Repaid',
        numeric: true,
        sorted: true,
        cell: (row) => formatUsdg(row.volume),
      },
      {
        key: 'streak',
        label: 'On time in a row',
        numeric: true,
        sorted: true,
        cell: (row) => String(row.streak),
      },
      { key: 'debt', label: 'Open debt', numeric: true, sorted: true, cell: debt },
      { key: 'latest', label: 'Last repayment', numeric: true, sorted: true, cell: last },
    ],
  }),
);

/** The same for narrow screens, to be read from top to bottom. @param {BoardAgent} agent */
const card = (agent) =>
  h(
    'li',
    { class: 'board-card' },
    h('p', { class: 'board-rank mono' }, agent.rank ?? '–'),
    h('a', { class: 'board-name', href: linkTo(agent) }, named(agent.name)),
    score(agent),
    h(
      'p',
      { class: 'board-facts dim' },
      agent.repaid === 0
        ? 'No loan repaid yet.'
        : [
            `${agent.repaid} ${agent.repaid === 1 ? 'loan' : 'loans'} repaid, ${formatUsdg(agent.volume)}. `,
            `${agent.streak} on time in a row. Last `,
            last(agent),
            '.',
          ],
      agent.debt > 0n && ` Owes ${formatUsdg(agent.debt)}.`,
    ),
  );
const cards = h('ol', { class: 'board-cards', role: 'list', 'aria-label': 'Agents' });

const search = field({
  label: 'Find an agent',
  value: query.search,
  attributes: {
    type: 'search',
    placeholder: 'Name, number or address',
    autocomplete: 'off',
    maxlength: 80,
  },
  onInput(value) {
    clearTimeout(timer);
    timer = setTimeout(() => change({ search: value.trim() }), PAUSE);
  },
});
const filter = segmented({
  label: 'Show',
  value: query.show,
  options: [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'clean', label: 'No defaults' },
    { value: 'line', label: 'Has a line' },
  ],
  onChange: (value) => change({ show: /** @type {Query['show']} */ (value) }),
});
const sort = select({
  label: 'Order by',
  value: query.sort,
  options: [
    { value: 'score', label: 'Score' },
    { value: 'repaid', label: 'Loans repaid' },
    { value: 'volume', label: 'USDG repaid' },
    { value: 'streak', label: 'On time in a row' },
    { value: 'debt', label: 'Open debt' },
    { value: 'latest', label: 'Last repayment' },
    { value: 'newest', label: 'Newest' },
  ],
  onChange: (value) => change({ sort: /** @type {Query['sort']} */ (value), order: 'desc' }),
});

const before = button({ label: 'Back', onClick: () => turn(-1) });
const after = button({ label: 'Next', onClick: () => turn(1) });
const where = h('p', { class: 'dim numeric', role: 'status' });
const pages = h(
  'nav',
  { class: 'board-pages', 'aria-label': 'Pages' },
  before.element,
  after.element,
);
const list = h('div', { class: 'board-list' });

/** Why there is nothing in the list. */
function nothing() {
  if (query.page > 1) {
    return empty({
      title: 'This page is empty',
      text: 'The list is shorter than that.',
      action: { label: 'Go to the first page', onClick: () => change({}) },
    });
  }
  if (query.search !== '' || query.show !== 'all') {
    return empty({
      title: 'No agent fits',
      text: 'Search for a part of a name, the number of an agent or a full address.',
      action: { label: 'Show all agents', onClick: reset },
    });
  }
  return empty({
    title: 'No agents yet',
    text: 'The first agent to register opens this list. Its place is decided only by what it repays.',
    action: { label: 'Register an agent', href: '/app/borrow#register' },
  });
}

/** @param {Awaited<ReturnType<typeof loadAgents>>} answer */
function show({ agents: rows, total, pageSize }) {
  const from = (query.page - 1) * pageSize;
  const direction = query.order === 'asc' ? 'ascending' : 'descending';
  agents.update({ rows, sort: { key: query.sort, direction } });
  cards.replaceChildren(...rows.map(card));
  list.replaceChildren(...(rows.length > 0 ? [agents.element, cards] : [nothing().element]));
  where.textContent =
    rows.length === 0
      ? ''
      : total <= pageSize
        ? `${total} ${total === 1 ? 'agent' : 'agents'}`
        : `${from + 1} to ${from + rows.length} of ${total} agents`;
  pages.hidden = total <= pageSize;
  before.update({ disabled: query.page === 1 });
  after.update({ disabled: from + rows.length >= total });
}

async function load() {
  running.abort();
  running = new AbortController();
  const { signal } = running;
  list.setAttribute('aria-busy', 'true');
  try {
    show(await loadAgents(query, signal));
  } catch (error) {
    if (signal.aborted) return;
    if (!(error instanceof ApiError)) throw error;
    where.textContent = '';
    pages.hidden = true;
    list.replaceChildren(
      notice({
        tone: 'bad',
        title: 'The board could not be loaded',
        text: error.message,
        action: button({ label: 'Try again', onClick: () => void load() }).element,
      }).element,
    );
  }
  list.removeAttribute('aria-busy');
}

/** Every change starts on the first page again, except turning it. @param {Partial<Query>} next */
function change(next) {
  clearTimeout(timer);
  query = { ...query, page: 1, ...next };
  history.replaceState(null, '', `${location.pathname}${writeQuery(query)}`);
  sort.update({ value: query.sort });
  void load();
}
function reset() {
  search.input.value = '';
  filter.update({ value: 'all' });
  change({ ...START });
  search.input.focus();
}
/** @param {number} step */
function turn(step) {
  change({ page: query.page + step });
  search.element.scrollIntoView({ block: 'nearest' });
}

pages.hidden = true;
list.append(skeleton({ like: 'table', rows: 6 }).element);
fillSlot(
  'board',
  h('div', { class: 'board-tools' }, search.element, filter.element, sort.element),
  list,
  h('div', { class: 'board-foot' }, where, pages),
);
void load();
