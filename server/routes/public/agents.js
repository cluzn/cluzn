import { z } from 'zod';
import { HttpError } from '../../errors.js';
import {
  SHOWN,
  SORTS,
  findAgent,
  historyOf,
  linesOf,
  listAgents,
  loansOf,
  repaymentsOf,
} from '../../repo/agents.js';

const PAGE_SIZE = 25;
/** The newest of each. An agent with more says so with `more`. */
const MOST_LINES = 50;
const MOST_REPAYMENTS = 200;
const MOST_LOANS = 400;
const HISTORY_SIZE = 25;

export const agentsQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  sort: z.enum(SORTS).default('score'),
  order: z.enum(['desc', 'asc']).default('desc'),
  show: z.enum(SHOWN).default('all'),
  search: z.string().trim().max(80).default(''),
});

export const agentParams = z.strictObject({
  id: z.string().regex(/^[1-9]\d{0,17}$/, 'must be the number of an agent'),
});

/** The place to go on from, as the last answer gave it: block and number of the event. */
export const historyQuery = z.strictObject({
  before: z
    .string()
    .regex(/^\d{1,18}-\d{1,9}$/, 'must be the value of "next"')
    .transform((text) => {
      const [block, index] = text.split('-');
      return { block, index: Number(index) };
    })
    .optional(),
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
    return { deployed, agents: rows.map((row) => ({ rank: row.rank, ...describe(row) })), page: query.page, pageSize: PAGE_SIZE, total };
  };

/** @param {string} id */
export const noAgent = (id) =>
  new HttpError(404, 'agent_not_found', `There is no agent with number ${id}.`);

/** @param {any} row @returns {import('../../../src/domain/wall.js').Outcome} */
const outcomeOf = (row) =>
  row.name === 'Defaulted' ? 'defaulted' : row.on_time ? 'on_time' : 'late';

/** The loans that ended, newest first. @param {any[]} rows */
export const describeLoans = (rows) =>
  rows.map((row) => ({
    txHash: row.tx_hash,
    lineId: row.line_id,
    outcome: outcomeOf(row),
    amount: row.amount,
    counted: row.counted,
    time: row.block_time,
  }));

/** @param {import('../../create-app.js').Services} services */
export const agent =
  ({ db, chain, reader, deployed }) =>
  async (/** @type {{ params: { id: string } }} */ { params: { id } }) => {
    // One more than is shown tells whether there are more.
    const [row, lines, repayments, loans, chainScore] = await Promise.all([
      findAgent(db.sql, id),
      linesOf(db.sql, id, MOST_LINES + 1),
      repaymentsOf(db.sql, id, MOST_REPAYMENTS + 1),
      loansOf(db.sql, { chainId: chain.id, id, count: MOST_LOANS }),
      // The page can live without it. The reader has written down why.
      deployed ? reader.score(id).catch(() => null) : null,
    ]);
    if (!row) throw noAgent(id);
    return {
      deployed,
      agent: { ...describe(row), chainScore },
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
      loans: describeLoans(loans),
      loanCount: loans[0]?.total ?? 0,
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

/** What an event of the contracts is called here, and which of its values are shown.
 * @type {Record<string, (args: Record<string, any>) => object>} */
const HAPPENED = {
  AgentRegistered: ({ owner }) => ({ kind: 'registered', address: owner }),
  ProfileChanged: ({ name, active }) => ({ kind: 'profile_changed', name, active }),
  WalletChanged: ({ wallet }) => ({ kind: 'wallet_changed', address: wallet }),
  OwnerChanged: ({ owner }) => ({ kind: 'owner_changed', address: owner }),
  BlockedSet: ({ blocked }) => ({ kind: blocked ? 'blocked' : 'unblocked' }),
  LineOpened: ({ lineId, limit }) => ({ kind: 'line_opened', lineId, amount: limit }),
  LineClosed: ({ lineId }) => ({ kind: 'line_closed', lineId }),
  Drawn: ({ lineId, amount }) => ({ kind: 'loan_drawn', lineId, amount }),
  Repaid: ({ lineId, amount }) => ({ kind: 'loan_paid', lineId, amount }),
  LoanCleared: ({ lineId, principal, onTime }) => ({
    kind: onTime ? 'repaid_on_time' : 'repaid_late',
    lineId,
    amount: principal,
  }),
  Defaulted: ({ lineId, owed }) => ({ kind: 'defaulted', lineId, amount: owed }),
};

/** @param {import('../../create-app.js').Services} services */
export const agentHistory =
  ({ db, chain }) =>
  async (
    /** @type {{ params: { id: string }, query: import('zod').output<typeof historyQuery> }} */ {
      params: { id },
      query,
    },
  ) => {
    const rows = await historyOf(db.sql, {
      chainId: chain.id,
      id,
      before: query.before ?? null,
      count: HISTORY_SIZE + 1,
    });
    const shown = rows.slice(0, HISTORY_SIZE);
    const last = shown.at(-1);
    return {
      events: shown.map(({ name, args, tx_hash, block_number, block_time }) => ({
        ...HAPPENED[name](args),
        txHash: tx_hash,
        block: block_number,
        time: block_time,
      })),
      next: rows.length > HISTORY_SIZE && last ? `${last.block_number}-${last.log_index}` : null,
    };
  };

/** What the owner wrote about the agent somewhere else. @param {import('../../create-app.js').Services} services */
export const agentProfile =
  ({ db, readProfile }) =>
  async (/** @type {{ params: { id: string } }} */ { params: { id } }) => {
    const row = await findAgent(db.sql, id);
    if (!row) throw noAgent(id);
    return { profile: await readProfile(row.metadata_uri) };
  };
