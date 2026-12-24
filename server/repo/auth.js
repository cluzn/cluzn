/**
 * @param {import('../db.js').Sql} sql
 * @param {{ nonce: string, wallet: string, seconds: number }} options
 * @returns {Promise<{ issued_at: Date, expires_at: Date }>} by the clock of the database
 */
export async function addNonce(sql, { nonce, wallet, seconds }) {
  const [row] = await sql`
    INSERT INTO auth_nonces (nonce, wallet, expires_at)
    VALUES (${nonce}, ${wallet}, now() + make_interval(secs => ${seconds}))
    RETURNING issued_at, expires_at`;
  return row;
}

/**
 * Checks and marks in one statement: of two requests with the same nonce only one gets true.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ nonce: string, wallet: string }} options
 */
export async function takeNonce(sql, { nonce, wallet }) {
  const rows = await sql`
    UPDATE auth_nonces SET used_at = now()
    WHERE nonce = ${nonce} AND wallet = ${wallet} AND used_at IS NULL AND expires_at > now()
    RETURNING nonce`;
  return rows.length === 1;
}

/** @param {import('../db.js').Sql} sql */
export const forgetOldNonces = (sql) => sql`
  DELETE FROM auth_nonces WHERE expires_at < now() - interval '1 day'`;

/**
 * @param {import('../db.js').Sql} sql
 * @param {{ wallet: string, tokenHash: string, userAgentHash: string | null, seconds: number }} options
 * @returns {Promise<{ expires_at: Date }>}
 */
export async function addSession(sql, { wallet, tokenHash, userAgentHash, seconds }) {
  const [user] = await sql`
    INSERT INTO users (wallet) VALUES (${wallet})
    ON CONFLICT (wallet) DO UPDATE SET last_seen_at = now()
    RETURNING id`;
  await sql`DELETE FROM sessions WHERE user_id = ${user.id} AND expires_at < now()`;
  const [session] = await sql`
    INSERT INTO sessions (user_id, token_hash, user_agent_hash, expires_at)
    VALUES (${user.id}, ${tokenHash}, ${userAgentHash}, now() + make_interval(secs => ${seconds}))
    RETURNING expires_at`;
  return session;
}

/** @param {import('../db.js').Sql} sql @param {string} tokenHash */
export async function findSession(sql, tokenHash) {
  const [row] = await sql`
    SELECT s.id, s.user_id, u.wallet, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash} AND s.revoked_at IS NULL AND s.expires_at > now()`;
  return row ?? null;
}

/** @param {import('../db.js').Sql} sql @param {string} tokenHash @returns {Promise<string | null>} whose it was */
export async function endSession(sql, tokenHash) {
  const [row] = await sql`
    UPDATE sessions s SET revoked_at = now() FROM users u
    WHERE u.id = s.user_id AND s.token_hash = ${tokenHash} AND s.revoked_at IS NULL
    RETURNING u.wallet`;
  return row?.wallet ?? null;
}

/** @param {import('../db.js').Sql} sql @param {string} userId @returns {Promise<number>} how many ended */
export async function endAllSessions(sql, userId) {
  const rows = await sql`
    UPDATE sessions SET revoked_at = now()
    WHERE user_id = ${userId} AND revoked_at IS NULL AND expires_at > now()
    RETURNING id`;
  return rows.length;
}
