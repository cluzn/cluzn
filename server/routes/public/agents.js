import { z } from 'zod';
import { HttpError } from '../../errors.js';
import { SORTS, findAgent, linesOf, listAgents, repaymentsOf } from '../../repo/agents.js';

const PAGE_SIZE = 25;
/** The newest of each. An agent with more says so with `more`. */
const MOST_LINES = 50;
const MOST_REPAYMENTS = 200;

export const agentsQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  sort: z.enum(SORTS).default('score'),
  search: z.string().trim().max(80).default(''),
});

export const agentParams = z.strictObject({
  id: z.string().regex(/^[1-9]\d{0,17}$/, 'must be the number of an agent'),
});

/** @param {any} row */
const describe = (row) => ({
  id: row.agent_id,
  name: row.name,
  owner: row.owner,
  wallet: row.wallet,
  metadataUri: row.metadata_uri,
  active: row.active,
  blocked: row.blocked,
  createdAt: row.created_at,
  score: row.score,
  record: {
    repaid: row.repaid,
    late: row.late,
    defaults: row.defaults,
    streak: row.streak,
    volume: row.volume,
  },
  openDebt: row.open_debt,
  lastRepaidAt: row.last_repaid_at,
});

/** @param {import('../../create-app.js').Services} services */
export const agents =
  ({ db, deployed }) =>
  async (/** @type {{ query: import('zod').output<typeof agentsQuery> }} */ { query }) => {
    const { rows, total } = await listAgents(db.sql, { ...query, size: PAGE_SIZE });
    return { deployed, agents: rows.map(describe), page: query.page, pageSize: PAGE_SIZE, total };
  };

/** @param {import('../../create-app.js').Services} services */
export const agent =
  ({ db, deployed }) =>
  async (/** @type {{ params: { id: string } }} */ { params: { id } }) => {
    // One more than is shown tells whether there are more.
    const [row, lines, repayments] = await Promise.all([
      findAgent(db.sql, id),
      linesOf(db.sql, id, MOST_LINES + 1),
      repaymentsOf(db.sql, id, MOST_REPAYMENTS + 1),
    ]);
    if (!row) throw new HttpError(404, 'agent_not_found', `There is no agent with number ${id}.`);
    return {
      deployed,
      agent: describe(row),
      lines: lines.slice(0, MOST_LINES).map((line) => ({
        id: line.line_id,
        backer: line.backer,
        kind: line.kind,
        status: line.status,
        limit: line.limit_amount,
        feeBps: line.fee_bps,
        termSeconds: Number(line.term_seconds),
        principal: line.principal,
        fee: line.fee,
        drawn: line.drawn,
        drawnAt: line.drawn_at,
        dueAt: line.due_at,
      })),
      repayments: repayments.slice(0, MOST_REPAYMENTS).map((item) => ({
        txHash: item.tx_hash,
        lineId: item.line_id,
        payer: item.payer,
        amount: item.amount,
        remaining: item.remaining,
        time: item.block_time,
      })),
      more: { lines: lines.length > MOST_LINES, repayments: repayments.length > MOST_REPAYMENTS },
    };
  };
