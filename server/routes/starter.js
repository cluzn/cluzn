// Asking for a starter line. The operator grants it on the chain with their own wallet.
import { z } from 'zod';
import { audit } from '../audit.js';
import { HttpError } from '../errors.js';
import { addStarterRequest, latestStarterRequest } from '../repo/starter.js';

const agentId = z.string().regex(/^[1-9]\d{0,17}$/, 'must be the number of an agent');

/** @param {any} row */
const describe = (row) =>
  row && { status: row.status, createdAt: row.created_at, answer: row.answer };

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 */
export function addStarterRoutes(route, { db, reader, deployed }) {
  /** @param {string} wallet @param {string} id */
  const checkAgent = async (wallet, id) => {
    if (!deployed) {
      throw new HttpError(503, 'not_deployed', 'The contracts are not deployed on this network.');
    }
    if (!(await reader.controls(/** @type {`0x${string}`} */ (wallet), BigInt(id)))) {
      throw new HttpError(403, 'not_your_agent', 'This agent does not belong to your wallet.');
    }
  };

  route(
    'GET',
    '/api/starter-requests',
    { limit: 'read', session: 'required', query: z.strictObject({ agent: agentId }) },
    async ({ session, query }) => {
      const { wallet } = /** @type {import('../guard.js').Session} */ (session);
      await checkAgent(wallet, query.agent);
      return { request: describe(await latestStarterRequest(db.sql, query.agent)) };
    },
  );

  route(
    'POST',
    '/api/starter-requests',
    {
      limit: 'write',
      session: 'required',
      body: z.strictObject({ agentId, purpose: z.string().trim().min(20).max(1_000) }),
    },
    async ({ session, body, requestId }) => {
      const { wallet } = /** @type {import('../guard.js').Session} */ (session);
      await checkAgent(wallet, body.agentId);
      const row = await db.tx(async (sql) => {
        const added = await addStarterRequest(sql, { ...body, wallet });
        if (added) {
          await audit('starter.request', {
            sql,
            actor: wallet,
            target: `agent:${body.agentId}`,
            requestId,
          });
        }
        return added;
      });
      if (!row) {
        throw new HttpError(
          409,
          'already_requested',
          'This agent already has a request that waits for an answer.',
        );
      }
      return { request: describe(row) };
    },
  );
}
