import { part } from '../db.js';

/** What the board can be sorted by. The number of the agent makes the order the same on every page. */
const ORDERS = {
  score: part`coalesce(s.score, 0) DESC, a.agent_id`,
  volume: part`coalesce(s.volume, 0) DESC, a.agent_id`,
  repaid: part`coalesce(s.repaid, 0) DESC, a.agent_id`,
  streak: part`coalesce(s.streak, 0) DESC, a.agent_id`,
  newest: part`a.agent_id DESC`,
};
export const SORTS = /** @type {(keyof typeof ORDERS)[]} */ (Object.keys(ORDERS));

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
 * @param {import('../db.js').Sql} sql
 * @param {{ page: number, size: number, sort: keyof typeof ORDERS, search: string }} options
 */
export async function listAgents(sql, { page, size, sort, search }) {
  const where = matching(search);
  const [rows, [{ total }]] = await Promise.all([
    sql`
      SELECT ${COLUMNS} FROM agents a LEFT JOIN scores s USING (agent_id)
      WHERE ${where} ORDER BY ${ORDERS[sort]}
      LIMIT ${size} OFFSET ${(page - 1) * size}`,
    sql`SELECT count(*)::int AS total FROM agents a WHERE ${where}`,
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
