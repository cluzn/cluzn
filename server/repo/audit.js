/**
 * @param {import('../db.js').Sql} sql
 * @param {{ actor: string | null, action: string, target: string | null, detail: object, requestId: string | null }} entry
 */
export const addAudit = (sql, { actor, action, target, detail, requestId }) => sql`
  INSERT INTO audit_log (actor, action, target, detail, request_id)
  VALUES (${actor}, ${action}, ${target}, ${JSON.stringify(detail)}::jsonb, ${requestId})`;
