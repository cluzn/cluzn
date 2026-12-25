// The page "Keys": create one, see them, revoke one. A key is shown once and can never be read again.
import { z } from 'zod';
import { audit } from '../audit.js';
import { HttpError } from '../errors.js';
import { SCOPES, createKey } from '../keys.js';
import { addKey, listKeys, revokeKey } from '../repo/keys.js';

const MOST_KEYS = 10;
const MOST_SHOWN = 50;

const keyBody = z.strictObject({
  name: z.string().trim().min(1).max(64),
  scopes: z
    .array(z.enum(SCOPES))
    .min(1)
    .refine((scopes) => scopes.includes('read'), 'every key can read')
    .transform((scopes) => SCOPES.filter((scope) => scopes.includes(scope))),
});
const keyParams = z.strictObject({ id: z.uuid() });

/** @param {any} row */
const toKey = (row) => ({
  id: row.id,
  name: row.name,
  prefix: row.prefix,
  scopes: row.scopes,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
  revokedAt: row.revoked_at,
});

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 */
export function addKeyRoutes(route, { db }) {
  route('GET', '/api/keys', { limit: 'read', session: 'required' }, async ({ session }) => ({
    keys: (await listKeys(db.sql, session?.userId ?? '', MOST_SHOWN)).map(toKey),
    most: MOST_KEYS,
  }));

  route(
    'POST',
    '/api/keys',
    { limit: 'write', session: 'required', body: keyBody },
    async ({ session, body, requestId }) => {
      const { userId, wallet } = /** @type {import('../guard.js').Session} */ (session);
      const { secret, prefix, hash } = createKey();
      const row = await db.tx(async (sql) => {
        const added = await addKey(sql, { ...body, userId, prefix, hash, most: MOST_KEYS });
        if (!added) {
          throw new HttpError(
            409,
            'too_many_keys',
            `You have ${MOST_KEYS} keys that work. Revoke one before you create another.`,
          );
        }
        await audit('key.create', {
          sql,
          actor: wallet,
          target: added.id,
          requestId,
          detail: { scopes: body.scopes.join(' ') },
        });
        return added;
      });
      return { key: toKey(row), secret };
    },
  );

  route(
    'DELETE',
    '/api/keys/:id',
    { limit: 'write', session: 'required', params: keyParams },
    async ({ session, params, requestId }) => {
      const { userId, wallet } = /** @type {import('../guard.js').Session} */ (session);
      await db.tx(async (sql) => {
        if (!(await revokeKey(sql, userId, params.id))) {
          throw new HttpError(404, 'key_not_found', 'There is no working key like this.');
        }
        await audit('key.revoke', { sql, actor: wallet, target: params.id, requestId });
      });
      return { revoked: true };
    },
  );
}
