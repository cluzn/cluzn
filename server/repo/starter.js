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
