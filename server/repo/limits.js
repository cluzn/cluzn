/**
 * Counts one request. A single statement, so parallel requests can never both take the last place.
 *
 * @param {import('../db.js').Sql} sql
 * @param {string} bucket
 * @param {number} seconds length of a window
 * @returns {Promise<{ count: number, wait: number }>} requests in this window, and the seconds until the next one
 */
export async function countRequest(sql, bucket, seconds) {
  const [row] = await sql`
    INSERT INTO rate_limits (bucket, window_start, count)
    VALUES (${bucket}, to_timestamp(floor(extract(epoch FROM now()) / ${seconds}::int) * ${seconds}::int), 1)
    ON CONFLICT (bucket, window_start) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count,
      ceil(extract(epoch FROM window_start - now()) + ${seconds}::int)::int AS wait`;
  return { count: row.count, wait: Math.max(row.wait, 1) };
}

/** Windows that ended a day ago are of no use. @param {import('../db.js').Sql} sql */
export const forgetOldWindows = (sql) =>
  sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`;
