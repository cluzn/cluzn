// Which of the four ways to a line is open right now, and why not. The contracts decide in the end.
// This only spares a visitor a transaction that would be refused.
import { formatClzn, formatUsdg } from '../lib/money.js';
import { coverageFor, limitFor } from './loan.js';

/** The smallest line the pool opens, 1 USDG. */
export const MIN_LINE = 1_000_000n;

/** @typedef {'starter' | 'invite' | 'seat' | 'collateral'} Way */
/** @typedef {{ feeBps: number, term: number, left: bigint, coverage: bigint, paused: boolean }} Terms */
/**
 * @typedef {object} Facts
 * @property {Terms} terms of this way
 * @property {{ paused: boolean, maxLine: bigint }} pool
 * @property {bigint} maxStarter
 * @property {bigint} seatSize
 * @property {bigint} seatLine
 * @property {number} minRepaid
 * @property {number} assets how many tokens are accepted
 * @property {string} renews when the weekly limit starts again, in words: "3 days"
 */
/** @typedef {{ active: boolean, blocked: boolean, repaid: number, defaults: number, starter: boolean, seat: boolean }} AgentFacts */

/** @param {...bigint} values */
const least = (...values) => values.reduce((low, next) => (next < low ? next : low));

/** The largest line that could open now, for anybody. @param {Way} way @param {Facts} facts */
export function largestLine(way, { terms, pool, maxStarter, seatLine }) {
  const { left, coverage, feeBps } = terms;
  // A sponsor brings the coverage along, so what is free in that contract does not matter.
  if (way === 'invite') return least(left, pool.maxLine);
  const covered = least(left, pool.maxLine, limitFor(coverage, feeBps));
  if (way === 'starter') return least(covered, maxStarter);
  if (way === 'seat') return covered >= seatLine ? seatLine : 0n;
  return covered;
}

/** Why nobody can open a line this way now. Null when it is open. @param {Way} way @param {Facts} facts */
export function whyClosed(way, facts) {
  const { terms, pool, seatLine, assets, renews } = facts;
  if (terms.paused || pool.paused) return 'New lines are paused right now.';
  if (way === 'collateral' && assets === 0) return 'No token is accepted as collateral yet.';
  const smallest = way === 'seat' ? seatLine : MIN_LINE;
  if (way !== 'invite' && terms.coverage < coverageFor(smallest, terms.feeBps)) {
    return terms.coverage === 0n
      ? 'The treasury has not set aside any USDG for this yet, so no line can open.'
      : `The treasury has only ${formatUsdg(terms.coverage)} left for this. That is not enough for a line.`;
  }
  if (terms.left < smallest) {
    return `All lines of this week are taken. New ones open in ${renews}.`;
  }
  if (pool.maxLine < smallest) return 'The pool does not open lines of this size right now.';
  return null;
}

/** Why this agent cannot take this way. Null when it can. @param {Way} way @param {AgentFacts} agent */
export function whyNotAgent(way, agent) {
  if (agent.blocked) return 'This agent is blocked, so it cannot open a line.';
  if (!agent.active) return 'This agent is switched off by its owner, so it cannot open a line.';
  if (way === 'starter') {
    if (agent.defaults > 0)
      return 'This agent did not repay an earlier loan, so it gets no starter line.';
    if (agent.starter) return 'This agent already has a starter line.';
  }
  return null;
}

/**
 * What a seat asks for, one by one.
 *
 * @param {AgentFacts} agent @param {{ seatSize: bigint, minRepaid: number }} terms
 * @param {bigint | null} clzn in the wallet, null while it is not known
 */
export const seatConditions = (agent, { seatSize, minRepaid }, clzn) => [
  {
    text: `${minRepaid} counted loans. This agent has ${agent.repaid}.`,
    met: agent.repaid >= minRepaid,
  },
  { text: 'No default, ever.', met: agent.defaults === 0 },
  { text: 'No other seat at the same time.', met: !agent.seat },
  {
    text: `${formatClzn(seatSize)} in your wallet.${clzn === null ? '' : ` You have ${formatClzn(clzn)}.`}`,
    met: clzn !== null && clzn >= seatSize,
  },
];
