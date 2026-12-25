import { part } from '../db.js';

/** What the board can be sorted by. The number of the agent makes the order the same on every page, and
 * whoever has no value yet comes last in both directions. */
const ORDERS = {
  score: {
    desc: part`coalesce(s.score, 0) DESC, coalesce(s.volume, 0) DESC, a.agent_id`,
    asc: part`coalesce(s.score, 0), coalesce(s.volume, 0), a.agent_id`,
  },
  volume: {
    desc: part`coalesce(s.volume, 0) DESC, a.agent_id`,
    asc: part`coalesce(s.volume, 0), a.agent_id`,
  },
  repaid: {
    desc: part`coalesce(s.repaid, 0) DESC, a.agent_id`,
    asc: part`coalesce(s.repaid, 0), a.agent_id`,
  },
  streak: {
    desc: part`coalesce(s.streak, 0) DESC, a.agent_id`,
    asc: part`coalesce(s.streak, 0), a.agent_id`,
  },
  debt: { desc: part`open_debt DESC, a.agent_id`, asc: part`open_debt, a.agent_id` },
  latest: {
    desc: part`last_repaid_at DESC NULLS LAST, a.agent_id`,
    asc: part`last_repaid_at NULLS LAST, a.agent_id`,
  },
  newest: { desc: part`a.agent_id DESC`, asc: part`a.agent_id` },
};
export const SORTS = /** @type {(keyof typeof ORDERS)[]} */ (Object.keys(ORDERS));

const FILTERS = {
  all: part`true`,
  active: part`(a.active AND NOT a.blocked)`,
  clean: part`coalesce(s.defaults, 0) = 0`,
  line: part`EXISTS (SELECT 1 FROM lines l
    WHERE l.agent_id = a.agent_id AND l.status IN ('open', 'drawn'))`,
};
export const SHOWN = /** @type {(keyof typeof FILTERS)[]} */ (Object.keys(FILTERS));

const COLUMNS = part`
  a.agent_id, a.owner, a.wallet, a.name, a.metadata_uri, a.active, a.blocked, a.created_at,
  coalesce(s.score, 0) AS score, coalesce(s.repaid, 0) AS repaid, coalesce(s.late, 0) AS late,
  coalesce(s.defaults, 0) AS defaults, coalesce(s.streak, 0) AS streak,
  coalesce(s.volume, 0) AS volume,
  (SELECT coalesce(sum(l.principal + l.fee), 0) FROM lines l
    WHERE l.agent_id = a.agent_id AND l.status = 'drawn') AS open_debt,
  (SELECT max(r.block_time) FROM repayments r WHERE r.agent_id = a.agent_id) AS last_repaid_at`;

/** The largest number that fits into the column. */
const MOST = 9_223_372_036_854_775_807n;

/** By number, by address, or by a piece of the name. @param {string} search */
function matching(search) {
  if (search === '') return part`true`;
  if (/^0x[0-9a-f]{40}$/i.test(search)) {
    const address = search.toLowerCase();
    return part`(a.owner = ${address} OR a.wallet = ${address})`;
  }
  // % and _ are wildcards in LIKE. Someone who types them means the character.
  const piece = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  if (/^\d{1,19}$/.test(search) && BigInt(search) <= MOST) {
    return part`(a.agent_id = ${search}::bigint OR a.name ILIKE ${piece})`;
  }
  return part`a.name ILIKE ${piece}`;
}

/**
 * The rank is the place among all agents with a score, whatever is searched for or shown.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ page: number, size: number, sort: keyof typeof ORDERS, order: 'asc' | 'desc', show: keyof typeof FILTERS, search: string }} options
 */
export async function listAgents(sql, { page, size, sort, order, show, search }) {
  const where = part`${matching(search)} AND ${FILTERS[show]}`;
  const [rows, [{ total }]] = await Promise.all([
    sql`
      WITH ranks AS (
        SELECT agent_id, row_number() OVER (ORDER BY score DESC, volume DESC, agent_id)::int AS rank
        FROM scores WHERE score > 0
      )
      SELECT ${COLUMNS}, ranks.rank
      FROM agents a LEFT JOIN scores s USING (agent_id) LEFT JOIN ranks USING (agent_id)
      WHERE ${where} ORDER BY ${ORDERS[sort][order]}
      LIMIT ${size} OFFSET ${(page - 1) * size}`,
    sql`SELECT count(*)::int AS total
      FROM agents a LEFT JOIN scores s USING (agent_id) WHERE ${where}`,
  ]);
  return { rows, total };
}

/** @param {import('../db.js').Sql} sql @param {string} id */
export async function findAgent(sql, id) {
  const [row] = await sql`
    SELECT ${COLUMNS} FROM agents a LEFT JOIN scores s USING (agent_id)
    WHERE a.agent_id = ${id}::bigint`;
  return row ?? null;
}

/** @param {import('../db.js').Sql} sql @param {string} id @param {number} count */
export const linesOf = (sql, id, count) => sql`
  SELECT line_id, backer, kind, status, limit_amount, fee_bps, term_seconds, principal, fee, drawn,
    drawn_at, due_at
  FROM lines WHERE agent_id = ${id}::bigint ORDER BY line_id DESC LIMIT ${count}`;

/** @param {import('../db.js').Sql} sql @param {string} id @param {number} count */
export const repaymentsOf = (sql, id, count) => sql`
  SELECT tx_hash, line_id, payer, amount, remaining, block_time
  FROM repayments WHERE agent_id = ${id}::bigint
  ORDER BY block_time DESC, log_index DESC LIMIT ${count}`;

/**
 * Every loan that ended, newest first. The contract of the score says whether it counted right before the
 * pool says that it is repaid.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ chainId: number, id: string, count: number }} options
 */
export const loansOf = (sql, { chainId, id, count }) => sql`
  SELECT e.name, e.tx_hash, e.block_time, e.args->>'lineId' AS line_id,
    coalesce(e.args->>'principal', e.args->>'owed') AS amount,
    (e.args->>'onTime')::boolean AS on_time, (r.args->>'counted')::boolean AS counted,
    (count(*) OVER ())::int AS total
  FROM chain_events e
  LEFT JOIN chain_events r ON r.chain_id = e.chain_id AND r.tx_hash = e.tx_hash
    AND r.log_index = e.log_index - 1 AND r.name = 'RepaymentRecorded'
  WHERE e.chain_id = ${chainId} AND e.args ? 'agentId' AND e.args->>'agentId' = ${id}
    AND e.name IN ('LoanCleared', 'Defaulted')
  ORDER BY e.block_number DESC, e.log_index DESC LIMIT ${count}`;

/**
 * What happened to an agent, newest first. Events that say the same a second time are left out.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ chainId: number, id: string, before: { block: string, index: number } | null, count: number }} options
 */
export const historyOf = (sql, { chainId, id, before, count }) => sql`
  SELECT name, tx_hash, block_number, log_index, block_time, args
  FROM chain_events
  WHERE chain_id = ${chainId} AND args ? 'agentId' AND args->>'agentId' = ${id}
    AND name IN ('AgentRegistered', 'ProfileChanged', 'WalletChanged', 'OwnerChanged', 'BlockedSet',
      'LineOpened', 'LineClosed', 'Drawn', 'Repaid', 'LoanCleared', 'Defaulted')
    AND ${before ? part`(block_number, log_index) < (${before.block}::bigint, ${before.index}::int)` : part`true`}
  ORDER BY block_number DESC, log_index DESC LIMIT ${count}`;
