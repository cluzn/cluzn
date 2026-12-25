// Everything that happened to an agent, newest first, each line with its transaction.
import { transactionLink } from '../../config/chain.js';
import { h } from '../../lib/dom.js';
import { ApiError } from '../../lib/http.js';
import { formatUsdg } from '../../lib/money.js';
import { formatDate } from '../../lib/time.js';
import { shorten } from '../../ui/address.js';
import { button } from '../../ui/button.js';
import { notice } from '../../ui/notice.js';
import { loadHappenings } from './record.js';

/** @typedef {import('./record.js').Happening} Happening */

/** @type {Record<string, (event: Happening) => string>} */
const WORDS = {
  registered: () => 'Registered',
  profile_changed: ({ active }) =>
    active === false ? 'Profile saved, agent paused by its owner' : 'Profile saved',
  wallet_changed: ({ address }) => `Wallet set${address ? ` to ${shorten(address)}` : ''}`,
  owner_changed: ({ address }) => `New owner${address ? ` ${shorten(address)}` : ''}`,
  blocked: () => 'Blocked from new loans',
  unblocked: () => 'No longer blocked',
  line_opened: ({ lineId }) => `Line ${lineId} opened`,
  line_closed: ({ lineId }) => `Line ${lineId} closed`,
  loan_drawn: ({ lineId }) => `Drew on line ${lineId}`,
  loan_paid: ({ lineId }) => `Paid on line ${lineId}`,
  repaid_on_time: ({ lineId }) => `Loan on line ${lineId} repaid on time`,
  repaid_late: ({ lineId }) => `Loan on line ${lineId} repaid late`,
  defaulted: ({ lineId }) => `Default on line ${lineId}`,
};

/** Null for something this page does not know. @param {Happening} event */
export const sayHappening = (event) =>
  Object.hasOwn(WORDS, event.kind) ? WORDS[event.kind](event) : null;

/** @param {Happening} event */
function entry(event) {
  const text = sayHappening(event);
  if (!text) return null;
  return h(
    'li',
    { 'data-kind': event.kind },
    h('span', { class: 'history-what' }, text),
    h('span', { class: 'history-amount mono' }, event.amount !== null && formatUsdg(event.amount)),
    h('time', { class: 'history-when dim numeric' }, formatDate(event.time)),
    h(
      'a',
      {
        class: 'history-link mono',
        href: transactionLink(event.txHash),
        target: '_blank',
        rel: 'noreferrer',
        'aria-label': `Transaction ${shorten(event.txHash)}: ${text}`,
      },
      shorten(event.txHash),
    ),
  );
}

/** @param {string} id */
export function agentHistory(id) {
  const list = h('ol', { class: 'history', role: 'list' });
  const problem = h('div', null);
  const more = button({ label: 'Show older', busyLabels: ['Loading'], onClick: () => void load() });
  /** @type {string | null} */
  let next = null;

  async function load() {
    more.update({ busy: 'Loading' });
    problem.replaceChildren();
    try {
      const answer = await loadHappenings(id, next);
      next = answer.next;
      const entries = answer.events.map(entry).filter((item) => item !== null);
      list.append(...entries);
      more.element.hidden = next === null;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      more.element.hidden = false;
      problem.replaceChildren(
        notice({ tone: 'bad', title: 'The history could not be loaded', text: error.message })
          .element,
      );
    } finally {
      more.update({ busy: null, label: problem.hasChildNodes() ? 'Try again' : 'Show older' });
    }
  }
  more.element.hidden = true;
  void load();
  return h(
    'div',
    { class: 'flow' },
    list,
    problem,
    h('div', { class: 'agent-older' }, more.element),
  );
}
