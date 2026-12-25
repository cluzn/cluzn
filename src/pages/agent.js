import './agent/agent.css';
import { MAX_SCORE } from '../domain/score.js';
import { $, h } from '../lib/dom.js';
import { ApiError } from '../lib/http.js';
import { formatUsdg } from '../lib/money.js';
import { formatDate, formatDay } from '../lib/time.js';
import { address } from '../ui/address.js';
import { button } from '../ui/button.js';
import { empty } from '../ui/empty.js';
import { keyValue } from '../ui/key-value.js';
import { meter } from '../ui/meter.js';
import { notice } from '../ui/notice.js';
import { skeleton } from '../ui/skeleton.js';
import { statusMark } from '../ui/status-mark.js';
import { table } from '../ui/table.js';
import { readAgentId } from './agent-id.js';
import { agentHistory } from './agent/history.js';
import { loadProfile, loadRecord } from './agent/record.js';
import { repaymentWall } from './agent/wall-view.js';
import { shownScore, whyThisScore } from './agent/why.js';
import { WAY_NAMES } from './app/way-names.js';
import { fillSlot, split } from './parts.js';

/** @typedef {import('./agent/record.js').AgentRecord} AgentRecord */

const id = readAgentId(location.search);
const title = $('#agent-title');
const lead = $('.page-head .lead');

/** @param {string} name @param {...(Node | string)} content */
const section = (name, ...content) =>
  h('section', { class: 'block' }, h('h2', { class: 'heading' }, name), content);

/** What the owner wrote elsewhere. It arrives after the rest. @param {AgentRecord} agent */
function profile(agent) {
  const place = h('div', { class: 'agent-profile' });
  if (!agent.hasProfile) return place;
  loadProfile(agent.id).then(
    (found) => {
      if (!found) return;
      if (found.state !== 'read') {
        const why =
          found.state === 'refused'
            ? 'The owner linked a description at an address that we do not open.'
            : 'The owner linked a description that could not be read.';
        place.append(h('p', { class: 'dim' }, why));
        return;
      }
      if (found.description) {
        place.append(
          h('p', { class: 'dim small' }, 'The owner writes:'),
          h('p', { class: 'agent-name' }, h('bdi', null, found.description)),
        );
      }
      if (found.website) {
        place.append(
          h(
            'p',
            null,
            h(
              'a',
              { href: found.website, target: '_blank', rel: 'nofollow ugc noopener noreferrer' },
              new URL(found.website).hostname,
            ),
          ),
        );
      }
    },
    (error) => console.warn('What the owner wrote could not be loaded', error),
  );
  return place;
}

/** @param {AgentRecord} agent */
function standing({ blocked, active }) {
  if (blocked) return 'Blocked from new loans';
  return active ? 'Active' : 'Paused by its owner';
}

/** @param {AgentRecord} agent */
function top(agent) {
  const score = shownScore(agent);
  return split(
    h(
      'div',
      { class: 'flow' },
      meter({
        label: 'Score',
        value: BigInt(score),
        max: BigInt(MAX_SCORE),
        text: `${score} of ${MAX_SCORE.toLocaleString('en-US')}`,
      }).element,
      profile(agent),
      h(
        'p',
        null,
        h('a', { href: `/api/og/agent/${agent.id}`, target: '_blank' }, 'Open the share image'),
      ),
    ),
    keyValue({
      rows: [
        { label: 'State', value: standing(agent) },
        { label: 'Owner', value: address({ value: agent.owner }).element },
        { label: 'Wallet', value: address({ value: agent.wallet }).element },
        { label: 'Member since', value: formatDay(agent.createdAt) },
        { label: 'Open debt', value: agent.debt === 0n ? 'None' : formatUsdg(agent.debt) },
      ],
    }).element,
  );
}

/** @param {AgentRecord} agent */
function wall({ loans, loanCount }) {
  if (loans.length === 0) {
    return empty({
      title: 'No stone laid yet',
      text: 'The first loan this agent repays becomes the first block of its wall.',
    }).element;
  }
  const text =
    loanCount > loans.length
      ? `The newest ${loans.length} of ${loanCount} loans, one block each. The wider, the larger the loan.`
      : 'One block for each loan, from the bottom left. The wider, the larger the loan.';
  return h('div', { class: 'flow' }, h('p', { class: 'block-lead' }, text), repaymentWall(loans));
}

/** @param {AgentRecord} agent */
function lines(agent) {
  if (agent.lines.length === 0) {
    return empty({ title: 'No line yet', text: 'This agent has not been given a line.' }).element;
  }
  const list = table({
    caption: 'Lines',
    rows: agent.lines,
    columns: [
      { key: 'id', label: 'Line', cell: (row) => `Line ${row.id}` },
      {
        key: 'kind',
        label: 'Backed by',
        cell: (row) =>
          WAY_NAMES[/** @type {keyof typeof WAY_NAMES} */ (row.kind)] ?? 'Another contract',
      },
      {
        key: 'state',
        label: 'State',
        cell: (row) =>
          statusMark({
            state:
              row.state === 'drawn' && row.dueAt && row.dueAt < Date.now() ? 'late' : row.state,
          }).element,
      },
      { key: 'limit', label: 'Limit', numeric: true, cell: (row) => formatUsdg(row.limit) },
      {
        key: 'owed',
        label: 'Owed',
        numeric: true,
        cell: (row) => (row.owed === 0n ? 'Nothing' : formatUsdg(row.owed)),
      },
      {
        key: 'due',
        label: 'Due',
        numeric: true,
        cell: (row) => (row.state === 'drawn' && row.dueAt ? formatDate(row.dueAt) : '–'),
      },
    ],
  }).element;
  return agent.moreLines
    ? h('div', { class: 'flow' }, list, h('p', { class: 'dim' }, 'Older lines are in the history.'))
    : list;
}

/** @param {AgentRecord} agent */
function show(agent) {
  const name = agent.name.trim() || `Agent ${agent.id}`;
  title?.replaceChildren(h('bdi', { class: 'agent-name' }, name));
  if (lead) lead.textContent = `Agent ${agent.id} on Robinhood Chain.`;
  document.title = `${name} | Cluzn`;
  fillSlot(
    'agent',
    h('div', { class: 'block' }, top(agent)),
    section('Repayment wall', wall(agent)),
    section('Why this score', whyThisScore(agent)),
    section('Lines', lines(agent)),
    section('History', agentHistory(agent.id)),
  );
}

/** @param {{ title: string, text: string }} words */
const missing = (words) =>
  fillSlot(
    'agent',
    empty({ ...words, action: { label: 'Open the board', href: '/board' } }).element,
  );

/** @param {bigint} number */
async function load(number) {
  if (title) title.textContent = `Agent ${number}`;
  document.title = `Agent ${number} | Cluzn`;
  fillSlot('agent', skeleton({ like: 'text', rows: 6 }).element);
  try {
    const agent = await loadRecord(number);
    if (agent) show(agent);
    else throw new ApiError(200, 'bad_response', 'The server sent an answer we cannot read.');
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    // A number that is too long for the registry is refused, which means the same to the visitor.
    if (error.status === 404 || error.status === 400) {
      missing({
        title: `There is no agent ${number}`,
        text: 'Agents are numbered in the order they register. A new one appears here after a minute or two.',
      });
      return;
    }
    fillSlot(
      'agent',
      notice({
        tone: 'bad',
        title: 'This agent could not be loaded',
        text: error.message,
        action: button({ label: 'Try again', onClick: () => void load(number) }).element,
      }).element,
    );
  }
}

if (id === null) {
  missing({ title: 'No agent chosen', text: 'Pick an agent on the board to see its record.' });
} else void load(id);
