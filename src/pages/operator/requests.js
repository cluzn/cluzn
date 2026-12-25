// Agents that ask for a starter line. Yes is a grant from the wallet of the operator, no is a reason.
import { grantStarter } from '../../chain/writes.js';
import { coverageFor, feeFor } from '../../domain/loan.js';
import { h } from '../../lib/dom.js';
import { USDG_DECIMALS, formatPercentBps, formatUsdg, toInputText } from '../../lib/money.js';
import { formatDate } from '../../lib/time.js';
import { address } from '../../ui/address.js';
import { amountField } from '../../ui/amount-field.js';
import { button } from '../../ui/button.js';
import { dialog } from '../../ui/dialog.js';
import { empty } from '../../ui/empty.js';
import { field } from '../../ui/field.js';
import { keyValue } from '../../ui/key-value.js';
import { openAction } from '../app/action.js';
import { keyed, least } from '../app/shared.js';
import { post, press, writeDown } from './console-api.js';

const MOST_ANSWER = 500;

/** @typedef {import('./console-api.js').Overview['requests'][number]} Request */
/** @typedef {{ agent: import('../../chain/reads.js').Agent | null, hasLine: boolean }} AgentFacts */
/**
 * @typedef {object} Context
 * @property {Map<string, AgentFacts>} agents by number
 * @property {import('../../chain/reads.js').Ways} ways
 * @property {boolean} mayGrant whether the contract lets this wallet grant
 * @property {() => void} reload
 */

/** @param {Request} request @param {Context} context */
function openGrant({ agentId }, { ways, reload, agents }) {
  let refresh = () => {};
  const { feeBps, term, left } = ways.starter;
  const name = agents.get(agentId)?.agent?.name ?? `agent ${agentId}`;
  const most = least(ways.maxStarter, left);
  const amount = amountField({
    label: 'Limit',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balance: most,
    balanceLabel: 'You can grant',
    hint: `The agent can draw up to this much, one loan at a time, for ${term / 86_400} days.`,
    onChange: () => refresh(),
  });
  amount.input.value = toInputText(most, USDG_DECIMALS);
  amount.update();
  ({ refresh } = openAction({
    title: 'Grant the starter line',
    fields: [amount.element],
    review() {
      const limit = amount.value();
      if (limit === null) return null;
      const covered = coverageFor(limit, feeBps);
      const free = ways.starter.coverage;
      return {
        leaves: 'Nothing',
        returns: `A line of ${formatUsdg(limit)} for ${name}`,
        fee: `None. The agent pays ${formatPercentBps(feeBps)} for each loan, here ${formatUsdg(feeFor(limit, feeBps))}`,
        contract: 'CluznStarter',
        note:
          covered > free
            ? `This needs ${formatUsdg(covered)} of free coverage in CluznStarter, and there are ${formatUsdg(free)}. The contract will refuse until the treasury adds more.`
            : `${formatUsdg(covered)} of the coverage are locked for it. If the loan is not repaid, they are lost.`,
        done: `Granted ${formatUsdg(limit)} to ${name}`,
        steps: grantStarter(BigInt(agentId), limit),
      };
    },
    afterwards: writeDown(reload),
  }));
}

/** @param {Request} request @param {() => void} reload */
function openDecline({ id, agentId }, reload) {
  const reason = field({
    label: 'Reason',
    hint: `Whoever asked reads this, word for word. At most ${MOST_ANSWER} characters.`,
    rows: 4,
    attributes: { maxlength: MOST_ANSWER },
    onInput: (text) => send.update({ disabled: text.trim() === '' }),
  });
  const send = button({
    label: 'Decline the request',
    kind: 'danger',
    size: 52,
    disabled: true,
    onClick: () =>
      press(send, {
        busy: 'Declining',
        work: () => post(`/starter-requests/${id}/decline`, { answer: reason.input.value.trim() }),
        done: `Declined the request of agent ${agentId}`,
        after() {
          box.close();
          reload();
        },
      }),
  });
  const cancel = button({ label: 'Cancel', kind: 'quiet', size: 52, onClick: () => box.close() });
  const box = dialog({
    title: 'Decline the request',
    content: [reason.element],
    actions: [send.element, cancel.element],
    onClose: () => box.element.remove(),
  });
  box.open();
}

/** Why the contract would refuse, or null. @param {AgentFacts | undefined} facts @param {Context} context */
export function whyNotGrant(facts, { ways, mayGrant }) {
  if (!facts?.agent) return 'This agent is not on the chain.';
  const { agent, hasLine } = facts;
  if (hasLine)
    return 'This agent already has a starter line. Write that down to close the request.';
  if (!mayGrant)
    return 'Your wallet does not have SPONSOR_ROLE on CluznStarter, so it cannot grant.';
  if (Number(agent.defaults) > 0)
    return 'This agent has defaulted before. The contract refuses a line.';
  if (agent.blocked) return 'This agent is blocked.';
  if (ways.starter.paused) return 'CluznStarter is paused.';
  if (ways.starter.coverage === 0n) {
    return 'CluznStarter has no free coverage. The treasury has to add USDG before a line can open.';
  }
  if (ways.starter.left === 0n) return 'The limit of this week is used up.';
  return null;
}

/** @param {Request} request @param {Context} context */
function requestCard(request, context) {
  const { id, agentId, wallet, purpose, createdAt } = request;
  const { reload } = context;
  const facts = context.agents.get(agentId);
  const agent = facts?.agent;
  const reason = whyNotGrant(facts, context);
  const record = button({
    label: 'Write down the line',
    kind: 'primary',
    onClick: () =>
      press(record, {
        busy: 'Writing',
        work: () => post(`/starter-requests/${id}/granted`),
        done: 'The request is closed as granted',
        after: reload,
      }),
  });
  return h(
    'article',
    { class: 'line-card', 'aria-label': `Request of agent ${agentId}` },
    h(
      'header',
      { class: 'line-head' },
      h('h3', null, agent?.name ?? `Agent ${agentId}`),
      h('p', { class: 'dim' }, `Agent ${agentId}, asked on ${formatDate(Date.parse(createdAt))}`),
    ),
    h('blockquote', { class: 'purpose' }, purpose),
    keyValue({
      rows: [
        { label: 'Asked by', value: address({ value: wallet }).element },
        ...(agent
          ? [
              { label: 'Score', value: String(agent.score) },
              { label: 'Loans repaid', value: String(agent.repaid) },
              { label: 'Defaults', value: String(agent.defaults) },
            ]
          : []),
      ],
    }).element,
    reason && h('p', { class: 'line-note' }, reason),
    h(
      'div',
      { class: 'line-actions' },
      facts?.hasLine
        ? keyed(`record-${id}`, record)
        : keyed(
            `grant-${id}`,
            button({
              label: 'Grant the line',
              kind: 'primary',
              disabled: reason !== null,
              onClick: () => openGrant(request, context),
            }),
          ),
      keyed(
        `decline-${id}`,
        button({ label: 'Decline', onClick: () => openDecline(request, reload) }),
      ),
    ),
  );
}

/** @param {Request[]} requests @param {Context} context */
export const requestList = (requests, context) =>
  requests.length === 0
    ? empty({
        title: 'No requests',
        text: 'Agents that ask for a starter line wait here for your decision.',
      }).element
    : h(
        'div',
        { class: 'line-list' },
        requests.map((request) => requestCard(request, context)),
      );
