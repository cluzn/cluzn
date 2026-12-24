// Writes down who did what. The database lets the app add lines here, but never change or remove one.
import { addAudit } from './repo/audit.js';

/** Everything that has to leave a trace. An operator action is `operator.` and its name. */
const ACTIONS = new Set([
  'auth.sign_in',
  'auth.sign_out',
  'auth.sign_out_all',
  'key.create',
  'key.revoke',
  'spec.upload',
  'starter.request',
]);
const OPERATOR = /^operator\.[a-z_]+$/;
/** Names of details that would hold a secret. They are refused, because this table is kept for ever. */
const SECRET = /secret|password|token|signature|private|cookie|hash/i;

/**
 * @param {string} action
 * @param {{ sql: import('./db.js').Sql, actor?: string | null, target?: string | null, requestId?: string | null, detail?: Record<string, string | number | boolean | null> }} details
 *   sql: pass the one of the transaction, so that the action and its trace stand or fall together
 */
export async function audit(
  action,
  { sql, actor = null, target = null, requestId = null, detail = {} },
) {
  if (!ACTIONS.has(action) && !OPERATOR.test(action)) throw new Error(`Unknown action ${action}`);
  const name = Object.keys(detail).find((key) => SECRET.test(key));
  if (name) throw new Error(`"${name}" does not belong into the audit log`);
  await addAudit(sql, { actor, action, target, detail, requestId });
}
