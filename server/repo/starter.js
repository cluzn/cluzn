/**
 * Null when this agent already has a request that waits for an answer.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ agentId: string, wallet: string, purpose: string }} request
 */
export async function addStarterRequest(sql, { agentId, wallet, purpose }) {
  const [row] = await sql`
    INSERT INTO starter_requests (agent_id, wallet, purpose)
    VALUES (${agentId}::bigint, ${wallet}, ${purpose})
    ON CONFLICT (agent_id) WHERE status = 'waiting' DO NOTHING
    RETURNING id, status, created_at, answer`;
  return row ?? null;
}

/** @param {import('../db.js').Sql} sql @param {string} agentId */
export async function latestStarterRequest(sql, agentId) {
  const [row] = await sql`
    SELECT id, status, created_at, answer FROM starter_requests
    WHERE agent_id = ${agentId}::bigint ORDER BY created_at DESC LIMIT 1`;
  return row ?? null;
}

/** Every request that waits, the oldest first. @param {import('../db.js').Sql} sql */
export const listWaiting = (sql) => sql`
  SELECT id, agent_id, wallet, purpose, created_at FROM starter_requests
  WHERE status = 'waiting' ORDER BY created_at`;

/** @param {import('../db.js').Sql} sql @param {string} id */
export async function findStarterRequest(sql, id) {
  const [row] = await sql`
    SELECT id, agent_id, status FROM starter_requests WHERE id = ${id}::uuid`;
  return row ?? null;
}

/** Null when it no longer waits. @param {import('../db.js').Sql} sql @param {{ id: string, wallet: string, answer: string }} decision */
export async function declineStarterRequest(sql, { id, wallet, answer }) {
  const [row] = await sql`
    UPDATE starter_requests
    SET status = 'declined', answer = ${answer}, decided_at = now(), decided_by = ${wallet}
    WHERE id = ${id}::uuid AND status = 'waiting' RETURNING agent_id`;
  return row ?? null;
}

/** An agent has its line now, so its request is answered. @param {import('../db.js').Sql} sql @param {{ agentId: string, wallet: string }} grant */
export async function markStarterGranted(sql, { agentId, wallet }) {
  const rows = await sql`
    UPDATE starter_requests SET status = 'granted', decided_at = now(), decided_by = ${wallet}
    WHERE agent_id = ${agentId}::bigint AND status = 'waiting' RETURNING id`;
  return rows.length > 0;
}
