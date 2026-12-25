/** How far the copy of the chain is. Null before the indexer ran. @param {import('../db.js').Sql} sql @param {number} chainId */
export async function indexerState(sql, chainId) {
  const [row] = await sql`
    SELECT last_block, head_block, updated_at FROM indexer_state WHERE chain_id = ${chainId}`;
  return row ?? null;
}
