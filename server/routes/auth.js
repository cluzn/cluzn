import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit } from '../audit.js';
import { SESSION_SECONDS, newToken, sha256 } from '../auth/cookie.js';
import { NONCE_SECONDS, readSignIn } from '../auth/message.js';
import { HttpError } from '../errors.js';
import {
  addNonce,
  addSession,
  endAllSessions,
  endSession,
  forgetOldNonces,
  takeNonce,
} from '../repo/auth.js';
import { json } from '../router.js';

/** One request in this many also clears away old nonces. */
const CLEAN_EVERY = 50;

const nonceBody = z.strictObject({
  address: z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'must be an address'),
});
const verifyBody = z.strictObject({
  message: z.string().min(1).max(2_000),
  // Wallets that are contracts send much more than the 65 bytes of a key.
  signature: z
    .string()
    .max(40_000)
    .regex(/^0x([0-9a-fA-F]{2})+$/, 'must be hex'),
});

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 * @param {ReturnType<typeof import('../auth/cookie.js').sessionCookie>} cookie
 */
export function addAuthRoutes(route, { db, chain, reader }, cookie) {
  const signedOut = () => json({ address: null }, { headers: { 'set-cookie': cookie.clear() } });

  route('POST', '/api/auth/nonce', { limit: 'auth', body: nonceBody }, async ({ body }) => {
    const nonce = randomBytes(16).toString('hex');
    const row = await addNonce(db.sql, {
      nonce,
      wallet: body.address.toLowerCase(),
      seconds: NONCE_SECONDS,
    });
    if (Math.random() < 1 / CLEAN_EVERY) await forgetOldNonces(db.sql);
    // The times go along, because the clock of a visitor can be wrong.
    return { nonce, issuedAt: row.issued_at, expirationTime: row.expires_at };
  });

  route(
    'POST',
    '/api/auth/verify',
    { limit: 'auth', body: verifyBody },
    async ({ request, body, origin, requestId }) => {
      const { address, nonce } = readSignIn(body.message, { origin, chainId: chain.id });
      const wallet = address.toLowerCase();
      // Used up before the signature is looked at: every nonce gets one attempt.
      if (!(await takeNonce(db.sql, { nonce, wallet }))) {
        throw new HttpError(
          401,
          'nonce_used',
          'This sign-in request has expired or was already used. Try again.',
        );
      }
      const { message, signature } = body;
      if (!(await reader.isSignedBy({ address, message, signature }))) {
        throw new HttpError(
          401,
          'wrong_signature',
          'The signature does not belong to this wallet.',
        );
      }

      const token = newToken();
      const old = cookie.read(request);
      const agent = request.headers.get('user-agent');
      const session = await db.tx(async (sql) => {
        if (old) await endSession(sql, sha256(old));
        const added = await addSession(sql, {
          wallet,
          tokenHash: sha256(token),
          userAgentHash: agent ? sha256(agent) : null,
          seconds: SESSION_SECONDS,
        });
        await audit('auth.sign_in', { sql, actor: wallet, requestId });
        return added;
      });
      return json(
        { address: wallet, expiresAt: session.expires_at },
        { headers: { 'set-cookie': cookie.write(token) } },
      );
    },
  );

  // Not signed in is a normal answer here, not an error.
  route('GET', '/api/auth/me', { limit: 'read', session: 'optional' }, ({ session }) => ({
    address: session?.wallet ?? null,
    expiresAt: session?.expiresAt ?? null,
  }));

  route('POST', '/api/auth/logout', { limit: 'write' }, async ({ request, requestId }) => {
    const token = cookie.read(request);
    if (token) {
      await db.tx(async (sql) => {
        const wallet = await endSession(sql, sha256(token));
        if (wallet) await audit('auth.sign_out', { sql, actor: wallet, requestId });
      });
    }
    return signedOut();
  });

  route(
    'POST',
    '/api/auth/logout-all',
    { limit: 'write', session: 'required' },
    async ({ session, requestId }) => {
      const { userId, wallet } = /** @type {import('../guard.js').Session} */ (session);
      await db.tx(async (sql) => {
        const ended = await endAllSessions(sql, userId);
        await audit('auth.sign_out_all', { sql, actor: wallet, requestId, detail: { ended } });
      });
      return signedOut();
    },
  );
}
