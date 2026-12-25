import { z } from 'zod';
import { read } from '../../src/chain/contracts.js';
import { readLine } from '../../src/chain/reads.js';
import {
  MAX_SCORE,
  MIN_HELD,
  MIN_PRINCIPAL,
  MOST_FOR_DOLLARS,
  MOST_FOR_LOANS,
  MOST_FOR_STREAK,
  PER_LATE,
  PER_LOAN,
  PER_STREAK,
  scoreParts,
} from '../../src/domain/score.js';
import { loansOf } from '../repo/agents.js';
import { indexerState } from '../repo/indexer.js';
import { describeLoans } from '../routes/public/agents.js';
import {
  ToolError,
  agentId,
  count,
  fromContract,
  fromDatabase,
  iso,
  quoted,
  source,
  strangeText,
  usdg,
} from './shared.js';

const MOST_LINES = 10;
const MOST_LOANS = 10;
const NOBODY = '0x0000000000000000000000000000000000000000';

/** Every rule of the score. Without a record only what the rules are.
 * @param {import('../../src/domain/score.js').ScoreRecord | null} record */
function scoring(record) {
  const parts = record && scoreParts(record);
  return [
    {
      rule: 'Loans repaid that count',
      gives: `${PER_LOAN} points each, at most ${MOST_FOR_LOANS}`,
      has: record && String(record.repaid),
      points: parts && parts.loans,
    },
    {
      rule: 'USDG repaid',
      gives: `1 point for each USDG, at most ${MOST_FOR_DOLLARS}`,
      has: record && usdg(record.volume),
      points: parts && parts.dollars,
    },
    {
      rule: 'Loans repaid on time in a row',
      gives: `${PER_STREAK} points each, at most ${MOST_FOR_STREAK}`,
      has: record && String(record.streak),
      points: parts && parts.streak,
    },
    {
      rule: 'Loans repaid late',
      gives: `${PER_LATE} points less each, and the row starts again`,
      has: record && String(record.late),
      points: parts && -parts.late,
    },
    {
      rule: 'Defaults',
      gives: 'the whole score is halved for each one',
      has: record && String(record.defaults),
      points: parts && parts.score - parts.before,
    },
  ];
}

/** @type {import('./shared.js').Tool} */
export const agentRecord = {
  name: 'cluzn_agent_record',
  title: 'Record of an agent',
  description:
    'Score of an agent, every scoring rule with its points, its lines and its last 10 loans. Without agentId it returns only the rules, so use it for any question about how the score is counted.',
  inputSchema: z.strictObject({ agentId: agentId.optional() }),
  outputSchema: z.object({
    ok: z.literal(true),
    agent: z
      .object({
        id: z.string(),
        agentName: z.string(),
        owner: z.string(),
        wallet: z.string(),
        active: z.boolean(),
        blocked: z.boolean(),
        score: z.number(),
      })
      .nullable(),
    lowestScore: z.literal(0),
    highestScore: z.number(),
    scoring: z.array(
      z.object({
        rule: z.string(),
        gives: z.string(),
        has: z.string().nullable(),
        points: z.number().nullable(),
      }),
    ),
    counts: z.string(),
    lines: z
      .array(
        z.object({
          id: z.string(),
          way: z.string(),
          state: z.string(),
          limit: z.string(),
          debt: z.string(),
          due: z.string().nullable(),
        }),
      )
      .max(MOST_LINES),
    loans: z
      .array(
        z.object({
          line: z.string(),
          outcome: z.enum(['on_time', 'late', 'defaulted']),
          amount: z.string(),
          counted: z.boolean(),
          ended: z.string(),
        }),
      )
      .max(MOST_LOANS),
    source,
  }),

  async run({ agentId: id }, { at, db, chain }) {
    const { client, block, now } = await at();
    const rules = {
      lowestScore: 0,
      highestScore: MAX_SCORE,
      counts: `A loan counts when it is at least ${usdg(MIN_PRINCIPAL)} and was held for at least ${MIN_HELD / 3_600} hours.`,
    };
    if (id === undefined) {
      return {
        agent: null,
        scoring: scoring(null),
        ...rules,
        lines: [],
        loans: [],
        source: [fromContract('CluznScore', block)],
      };
    }
    const [view, rows, state] = await Promise.all([
      read(client, 'CluznLens', 'agentView', BigInt(id)),
      loansOf(db.sql, { chainId: chain.id, id, count: MOST_LOANS }),
      indexerState(db.sql, chain.id),
    ]);
    const { agent, record, score } = view;
    if (agent.owner === NOBODY) {
      throw new ToolError('not_found', `There is no agent with number ${id}.`);
    }
    const newest = [...view.lineIds].slice(-MOST_LINES).reverse();
    const lines = await Promise.all(newest.map((lineId) => readLine(client, lineId, now)));
    return {
      agent: {
        id,
        agentName: strangeText(agent.name),
        owner: agent.owner,
        wallet: agent.wallet,
        active: agent.active,
        blocked: agent.blocked,
        score: Number(score),
      },
      scoring: scoring({
        repaid: Number(record.repaid),
        late: Number(record.late),
        defaults: Number(record.defaults),
        streak: Number(record.streak),
        volume: record.volume,
      }),
      ...rules,
      lines: lines
        .filter((line) => line !== null)
        .map((line) => ({
          id: String(line.id),
          way: line.way ?? 'unknown',
          state: line.state,
          limit: usdg(line.limit),
          debt: usdg(line.debt),
          due: line.debt > 0n && line.dueAt > 0 ? iso(line.dueAt) : null,
        })),
      loans: describeLoans(rows).map((loan) => ({
        line: String(loan.lineId),
        outcome: loan.outcome,
        amount: usdg(BigInt(loan.amount)),
        counted: loan.counted === true,
        ended: loan.time.toISOString(),
      })),
      source: [fromContract('CluznLens', block), fromDatabase(state)],
    };
  },

  brief({ agent, scoring: rules, highestScore, counts, lines, loans }) {
    const say = (/** @type {any} */ { rule, gives, has, points }) =>
      has === null ? `${rule}: ${gives}.` : `${rule}: ${has}, ${points} points (${gives}).`;
    return [
      agent
        ? `Agent ${agent.id}, called ${quoted(agent.agentName)}, has a score of ${agent.score} out of ${highestScore}.`
        : `Every agent starts with a score of 0. The highest score is ${highestScore}. The rules:`,
      agent?.blocked && 'The agent is blocked and cannot borrow.',
      agent && !agent.active && 'The agent is switched off by its owner and cannot borrow.',
      ...rules.map(say),
      counts,
      agent && lines.length === 0 && 'It has no line.',
      ...lines.map(
        (/** @type {any} */ line) =>
          `Line ${line.id} (${line.way}): ${line.state}, limit ${line.limit}, debt ${line.debt}${line.due ? `, due ${line.due.slice(0, 10)}` : ''}.`,
      ),
      agent && loans.length === 0 && 'It has not finished a loan yet.',
      ...loans.map(
        (/** @type {any} */ loan) =>
          `Loan of ${loan.amount} on line ${loan.line}: ${loan.outcome.replace('_', ' ')} on ${loan.ended.slice(0, 10)}${loan.counted || loan.outcome === 'defaulted' ? '' : ', did not count'}.`,
      ),
    ]
      .filter(Boolean)
      .join('\n');
  },
  did: ({ agent, source: [{ block }] }) =>
    agent
      ? `Read the record of agent ${agent.id} at block ${count(block)}`
      : 'Read the rules of the score',
};
