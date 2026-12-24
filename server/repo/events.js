/**
 * The newest events for the live strip. The list of names has to be the one of the index
 * chain_events_strip, or the whole table is read.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ chainId: number, count: number }} options
 */
export const latestEvents = (sql, { chainId, count }) => sql`
  SELECT name, tx_hash, block_number, block_time, args
  FROM chain_events
  WHERE chain_id = ${chainId}
    AND name IN ('Drawn', 'Repaid', 'LineOpened', 'Bought', 'BoughtAndBurnt')
  ORDER BY block_number DESC, log_index DESC
  LIMIT ${count}`;
