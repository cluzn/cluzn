// API keys. Every statement about the keys of somebody asks for the user as well.

/** @typedef {import('../db.js').Sql} Sql */

/** The newest first, revoked ones last. @param {Sql} sql @param {string} userId @param {number} count */
export const listKeys = (sql, userId, count) => sql`
  SELECT id, name, prefix, scopes, created_at, last_used_at, revoked_at FROM api_keys
  WHERE user_id = ${userId}::uuid
  ORDER BY revoked_at IS NOT NULL, created_at DESC LIMIT ${count}`;

/**
 * Inside a transaction: the user is locked, so that two requests at once cannot both take the last place.
 *
 * @param {Sql} sql
 * @param {{ userId: string, name: string, prefix: string, hash: string, scopes: string[], most: number }} key
 * @returns {Promise<Record<string, any> | null>} null when the user has as many working keys as allowed
 */
export async function addKey(sql, { userId, name, prefix, hash, scopes, most }) {
  await sql`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  const [{ count }] = await sql`
    SELECT count(*)::int AS count FROM api_keys
    WHERE user_id = ${userId}::uuid AND revoked_at IS NULL`;
  if (count >= most) return null;
  const [row] = await sql`
    INSERT INTO api_keys (user_id, name, prefix, key_hash, scopes)
    VALUES (${userId}::uuid, ${name}, ${prefix}, ${hash}, ${scopes}::text[])
    RETURNING id, name, prefix, scopes, created_at, last_used_at, revoked_at`;
  return row;
}

/** @param {Sql} sql @param {string} userId @param {string} id @returns {Promise<boolean>} false: not one that works */
export async function revokeKey(sql, userId, id) {
  const rows = await sql`
    UPDATE api_keys SET revoked_at = now()
    WHERE id = ${id}::uuid AND user_id = ${userId}::uuid AND revoked_at IS NULL RETURNING id`;
  return rows.length > 0;
}

/**
 * Also notes when the key was used, at most once a minute, because a busy key would write all the time.
 *
 * @param {Sql} sql @param {string} hash @returns {Promise<{ id: string, scopes: string[] } | null>}
 */
export async function findKey(sql, hash) {
  const [row] = await sql`
    SELECT id, scopes, last_used_at IS NULL OR last_used_at < now() - interval '1 minute' AS stale
    FROM api_keys WHERE key_hash = ${hash} AND revoked_at IS NULL`;
  if (!row) return null;
  if (row.stale) await sql`UPDATE api_keys SET last_used_at = now() WHERE id = ${row.id}::uuid`;
  return { id: row.id, scopes: row.scopes };
}
