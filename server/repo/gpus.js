/** @param {import('../db.js').Sql} sql */
export const listGpus = (sql) => sql`
  SELECT gpu_id, name, price_per_hour, enabled, updated_at FROM gpu_models ORDER BY gpu_id`;

/**
 * The terms that can be bought now: the last thing the contract said about each length.
 *
 * @param {import('../db.js').Sql} sql
 * @param {number} chainId
 */
export const listGpuTerms = (sql, chainId) => sql`
  SELECT days, premium_bps FROM (
    SELECT DISTINCT ON (args->>'termDays')
      (args->>'termDays')::int AS days, (args->>'premiumBps')::int AS premium_bps,
      (args->>'allowed')::boolean AS allowed
    FROM chain_events
    WHERE chain_id = ${chainId} AND name = 'TermSet'
    ORDER BY args->>'termDays', block_number DESC, log_index DESC
  ) latest
  WHERE allowed ORDER BY days`;
