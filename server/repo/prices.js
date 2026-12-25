/** @typedef {import('../db.js').Sql} Sql */
/** @typedef {{ gpuId: bigint, gpuName: string, current: bigint, proposed: bigint, offer: bigint, provider: string, marginBps: number }} NewProposal */

/** Puts a new proposal in the place of the one that waits for the same model. @param {Sql} sql of a transaction @param {NewProposal} proposal */
export async function propose(sql, proposal) {
  const { gpuId, gpuName, current, proposed, offer, provider, marginBps } = proposal;
  await sql`
    UPDATE price_proposals SET status = 'replaced', decided_at = now()
    WHERE gpu_id = ${String(gpuId)}::bigint AND status = 'waiting'`;
  await sql`
    INSERT INTO price_proposals
      (gpu_id, gpu_name, current_price, proposed_price, offer_price, provider, margin_bps)
    VALUES (${String(gpuId)}::bigint, ${gpuName}, ${String(current)}::numeric, ${String(proposed)}::numeric,
      ${String(offer)}::numeric, ${provider}, ${marginBps})`;
}

/** @param {Sql} sql */
export const listProposals = (sql) => sql`
  SELECT id, gpu_id, gpu_name, current_price, proposed_price, offer_price, provider, margin_bps, created_at
  FROM price_proposals WHERE status = 'waiting' ORDER BY gpu_id`;

/** Null when it no longer waits. @param {Sql} sql @param {{ id: string, wallet: string }} decision */
export async function dismissProposal(sql, { id, wallet }) {
  const [row] = await sql`
    UPDATE price_proposals SET status = 'dismissed', decided_at = now(), decided_by = ${wallet}
    WHERE id = ${id}::uuid AND status = 'waiting' RETURNING gpu_id`;
  return row ?? null;
}

/** A price was set on the chain, so whatever waited for this model is answered. @param {Sql} sql
 * @param {{ gpuId: string, price: string, wallet: string }} sent */
export async function closeProposal(sql, { gpuId, price, wallet }) {
  await sql`
    UPDATE price_proposals SET decided_at = now(), decided_by = ${wallet},
      status = CASE WHEN proposed_price = ${price}::numeric THEN 'sent' ELSE 'replaced' END
    WHERE gpu_id = ${gpuId}::bigint AND status = 'waiting'`;
}

/** The price of each day in the last 30, the last change of the day. @param {Sql} sql */
export const listPriceHistory = (sql) => sql`
  SELECT DISTINCT ON (gpu_id, changed_at::date)
    gpu_id, to_char(changed_at::date, 'YYYY-MM-DD') AS day, price_per_hour
  FROM gpu_price_history WHERE changed_at > now() - interval '30 days'
  ORDER BY gpu_id, changed_at::date, block_number DESC, log_index DESC`;
