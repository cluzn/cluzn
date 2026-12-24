// The one thing a visitor should do next. What costs money when it waits comes first.
import { formatUsdg } from '../lib/money.js';

/** @typedef {{ id: bigint, state: string, debt: bigint, limit: bigint, mine: boolean, agentName: string }} LineFacts mine: this wallet owns or signs for the agent */
/** @typedef {{ id: bigint, name: string, asked: boolean, borrowing: boolean, signs: boolean }} AgentFacts asked: this wallet was asked to sign for the agent */
/** @typedef {{ lent: bigint, staked: bigint, rewards: bigint, refund: bigint, agents: AgentFacts[], lines: LineFacts[] }} Facts */
/** @typedef {{ tone: 'info' | 'warn' | 'bad', title: string, text: string, label: string, href: string }} Next */

/** Less than a cent is not worth the network fee. */
const WORTH_CLAIMING = 10_000n;

/** @param {LineFacts} line @returns {string} */
const to = ({ id }) => `/app/borrow?line=${id}`;

/** @param {Facts} facts @returns {Next | null} null when there is nothing yet, or nothing to do */
export function nextAction({ rewards, refund, agents, lines }) {
  const own = (/** @type {string} */ state) =>
    lines.find((line) => line.mine && line.state === state);
  const late = own('late') ?? own('grace');
  if (late) {
    return {
      tone: 'bad',
      title: `Repay ${formatUsdg(late.debt)} for ${late.agentName}`,
      text:
        late.state === 'late'
          ? 'The grace period is over. Anybody can mark this loan as defaulted, and then the backing is lost.'
          : 'The due date has passed. Repay before the grace period ends, or the backing can be lost.',
      label: 'Repay now',
      href: to(late),
    };
  }
  const soon = own('dueSoon');
  if (soon) {
    return {
      tone: 'warn',
      title: `${formatUsdg(soon.debt)} are due soon for ${soon.agentName}`,
      text: 'A loan that is repaid on time counts for the record of the agent.',
      label: 'Repay',
      href: to(soon),
    };
  }
  const asked = agents.find((agent) => agent.asked);
  if (asked) {
    return {
      tone: 'info',
      title: `${asked.name} wants this wallet to sign for it`,
      text: 'Accept only if you know this agent.',
      label: 'Look at it',
      href: '/app/borrow#register',
    };
  }
  if (refund > 0n) {
    return {
      tone: 'info',
      title: `${formatUsdg(refund)} are waiting for you`,
      text: 'This is what a default left of the USDG you locked as a sponsor.',
      label: 'Take it back',
      href: '/app/borrow#lines',
    };
  }
  if (rewards >= WORTH_CLAIMING) {
    return {
      tone: 'info',
      title: `You can claim ${formatUsdg(rewards)}`,
      text: 'It was paid out for the CLZN you stake.',
      label: 'Claim USDG',
      href: '/app/stake',
    };
  }
  const open = own('open');
  if (open && agents.some((agent) => agent.signs && agent.name === open.agentName)) {
    return {
      tone: 'info',
      title: `${open.agentName} can draw up to ${formatUsdg(open.limit)}`,
      text: 'The line is open and nothing is borrowed.',
      label: 'Look at the line',
      href: to(open),
    };
  }
  const without = agents.find((agent) => !agent.asked && !agent.borrowing);
  if (without) {
    return {
      tone: 'info',
      title: `${without.name} has no line yet`,
      text: 'A line needs somebody who backs it. There are four ways.',
      label: 'See the four ways',
      href: '/app/borrow#ways',
    };
  }
  return null;
}

/** @param {Facts} facts @param {bigint | number} minutes */
export const hasNothing = ({ lent, staked, rewards, refund, agents, lines }, minutes) =>
  lent + staked + rewards + refund === 0n &&
  agents.length + lines.length === 0 &&
  BigInt(minutes) === 0n;

const RANK = ['late', 'grace', 'dueSoon', 'drawn', 'open', 'defaulted', 'closed'];

/** What is due first comes first. @param {{ id: bigint, state: string, dueAt: number }} a @param {{ id: bigint, state: string, dueAt: number }} b */
export function byUrgency(a, b) {
  const isDrawn = (/** @type {{ state: string }} */ { state }) => RANK.indexOf(state) < 4;
  if (isDrawn(a) && isDrawn(b)) return a.dueAt - b.dueAt;
  return RANK.indexOf(a.state) - RANK.indexOf(b.state) || Number(b.id - a.id);
}
