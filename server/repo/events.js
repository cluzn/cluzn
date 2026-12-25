/**
 * The newest events for the live strip, without those below 1 USDG. The conditions have to be the ones of
 * the index chain_events_strip, word for word, or the whole table is read.
 *
 * @param {import('../db.js').Sql} sql
 * @param {{ chainId: number, count: number }} options
 */
export const latestEvents = (sql, { chainId, count }) => sql`
  SELECT name, tx_hash, block_number, block_time, args
  FROM chain_events
  WHERE chain_id = ${chainId}
    AND name IN ('Drawn', 'Repaid', 'LineOpened', 'Bought', 'BoughtAndBurnt')
    AND (CASE name
      WHEN 'LineOpened' THEN args->>'limit'
      WHEN 'Bought' THEN args->>'paid'
      WHEN 'BoughtAndBurnt' THEN args->>'usdgSpent'
      ELSE args->>'amount'
    END)::numeric >= 1000000
  ORDER BY block_number DESC, log_index DESC
  LIMIT ${count}`;
