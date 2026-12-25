// Which of the four ways to a line fits an agent and an amount, and every reason for it. A pure function:
// the same facts always give the same answer. The assistant explains this result and never decides itself.
import { formatExact, USDG_DECIMALS } from '../lib/money.js';
import { coverageFor, drawable, feeFor } from './loan.js';
import { MIN_LINE, largestLine } from './ways.js';

/** @typedef {import('./ways.js').Way} Way */
/** @typedef {import('./ways.js').Terms} Terms */
/** @typedef {import('./ways.js').AgentFacts} AgentFacts */
/** @typedef {{ rule: string, passed: boolean, value: string, needed: string }} Check */
/**
 * @typedef {object} Collateral what the visitor wants to lock
 * @property {string} symbol
 * @property {boolean} usable whether the contracts would use its price now
 * @property {bigint} limit the largest line that it backs
 */
/**
 * @typedef {object} Situation
 * @property {bigint} amount base units of USDG
 * @property {Record<Way, Terms> & { maxStarter: bigint, seatSize: bigint, seatLine: bigint, minRepaid: number }} ways
 * @property {{ paused: boolean, maxLine: bigint, idle: bigint, principal: bigint, maxUtilizationBps: number }} pool
 * @property {number} assets how many tokens are accepted as collateral
 * @property {AgentFacts | null} agent null: the question is about no agent in particular
 * @property {Collateral | null} collateral
 */
/**
 * @typedef {object} Verdict
 * @property {Way} way
 * @property {boolean} available
 * @property {Check[]} checks every rule, also the ones that passed
 * @property {number} feeBps
 * @property {bigint} fee
 * @property {bigint} repay
 * @property {number} term seconds
 * @property {bigint} largest the largest line this way could open now, for anybody
 * @property {bigint} backing USDG that is locked before the line opens
 */

/** What asks the least of the agent comes first. */
const EASE = /** @type {Way[]} */ (['starter', 'invite', 'collateral', 'seat']);

const usdg = (/** @type {bigint} */ amount) => `${formatExact(amount, USDG_DECIMALS)} USDG`;
const yes = (/** @type {boolean} */ value) => (value ? 'yes' : 'no');

/** @param {AgentFacts} agent @returns {Check[]} */
const anyWay = (agent) => [
  {
    rule: 'The agent is switched on',
    passed: agent.active,
    value: yes(agent.active),
    needed: 'yes',
  },
  { rule: 'The agent is blocked', passed: !agent.blocked, value: yes(agent.blocked), needed: 'no' },
];

/** @type {Record<Way, (situation: Situation) => Check[]>} */
const OWN_RULES = {
  starter: ({ agent }) =>
    agent
      ? [
          {
            rule: 'Defaults of the agent',
            passed: agent.defaults === 0,
            value: String(agent.defaults),
            needed: '0',
          },
          {
            rule: 'The agent has a starter line already',
            passed: !agent.starter,
            value: yes(agent.starter),
            needed: 'no',
          },
        ]
      : [],
  invite: () => [],
  seat: ({ agent, ways }) =>
    agent
      ? [
          {
            rule: 'Counted loans of the agent',
            passed: agent.repaid >= ways.minRepaid,
            value: String(agent.repaid),
            needed: `at least ${ways.minRepaid}`,
          },
          {
            rule: 'Defaults of the agent',
            passed: agent.defaults === 0,
            value: String(agent.defaults),
            needed: '0',
          },
          {
            rule: 'The agent has a seat already',
            passed: !agent.seat,
            value: yes(agent.seat),
            needed: 'no',
          },
        ]
      : [],
  collateral: ({ assets, collateral, amount }) => [
    {
      rule: 'Tokens accepted as collateral',
      passed: assets > 0,
      value: String(assets),
      needed: 'at least 1',
    },
    ...(collateral
      ? [
          {
            rule: `The price of ${collateral.symbol} can be used`,
            passed: collateral.usable,
            value: yes(collateral.usable),
            needed: 'yes',
          },
          {
            rule: `Line that this much ${collateral.symbol} backs`,
            passed: collateral.limit >= amount,
            value: usdg(collateral.limit),
            needed: usdg(amount),
          },
        ]
      : []),
  ],
};

/** @param {Way} way @param {Situation} situation @returns {Verdict} */
function judge(way, situation) {
  const { amount, ways, pool, agent } = situation;
  const { feeBps, term, left, coverage, paused } = ways[way];
  // A seat always opens the same line, however little is borrowed from it.
  const line = way === 'seat' ? ways.seatLine : amount;
  const backing = coverageFor(line, feeBps);
  const sizes = [pool.maxLine];
  if (way === 'starter') sizes.push(ways.maxStarter);
  if (way === 'seat') sizes.push(ways.seatLine);
  const most = sizes.reduce((low, next) => (next < low ? next : low));
  const free = drawable({ ...pool, limit: pool.idle });
  const stopped = paused || pool.paused;
  const checks = [
    {
      rule: 'Amount',
      passed: amount >= MIN_LINE && amount <= most,
      value: usdg(amount),
      needed: `${usdg(MIN_LINE)} to ${usdg(most)}`,
    },
    {
      rule: 'New lines are paused',
      passed: !stopped,
      value: yes(stopped),
      needed: 'no',
    },
    {
      rule: 'Lines left this week',
      passed: left >= line,
      value: usdg(left),
      needed: usdg(line),
    },
    // A sponsor brings this along. For the other ways it is the money of the treasury.
    ...(way === 'invite'
      ? []
      : [
          {
            rule: 'USDG the treasury has set aside',
            passed: coverage >= backing,
            value: usdg(coverage),
            needed: usdg(backing),
          },
        ]),
    {
      rule: 'USDG the pool can lend now',
      passed: free >= amount,
      value: usdg(free),
      needed: usdg(amount),
    },
    ...(agent ? anyWay(agent) : []),
    ...OWN_RULES[way](situation),
  ];
  const fee = feeFor(amount, feeBps);
  const facts = {
    terms: ways[way],
    pool,
    maxStarter: ways.maxStarter,
    seatSize: ways.seatSize,
    seatLine: ways.seatLine,
    minRepaid: ways.minRepaid,
    assets: situation.assets,
    renews: '',
  };
  const isOpen = !stopped && (way !== 'collateral' || situation.assets > 0);
  return {
    way,
    available: checks.every(({ passed }) => passed),
    checks,
    feeBps,
    fee,
    repay: amount + fee,
    term,
    largest: isOpen ? largestLine(way, facts) : 0n,
    backing,
  };
}

/**
 * All four ways, the best one first: what is available before what is not, then what asks the least of
 * the agent, or what misses the least.
 *
 * @param {Situation} situation
 * @returns {Verdict[]}
 */
export function underwrite(situation) {
  if (situation.amount <= 0n) throw new RangeError('A loan is more than zero');
  const failed = (/** @type {Verdict} */ { checks }) =>
    checks.filter(({ passed }) => !passed).length;
  return EASE.map((way) => judge(way, situation)).sort((a, b) => failed(a) - failed(b));
}
