// What happens around every route: where the request comes from, how often, and what is in it. A route
// says what it needs and cannot forget a check.
import { z } from 'zod';
import { sha256 } from './auth/cookie.js';
import { hashIp } from './client-ip.js';
import { HttpError } from './errors.js';
import { readKey } from './keys.js';
import { findSession } from './repo/auth.js';
import { json } from './router.js';
import { check, readQuery } from './validate.js';

/**
 * @typedef {object} Rules
 * @property {keyof typeof import('./limits.js').LIMITS | null} limit null only for a route that does no work
 * @property {{ fresh: number, stale: number }} [cache] seconds in which Vercel answers by itself, and in
 *   which it may still send the old answer while it fetches a new one
 * @property {'required' | 'optional'} [session] who is signed in. Never together with a cache.
 * @property {boolean} [open] for programs from anywhere: any origin may ask, there may be an API key, and
 *   cookies are not looked at. The handler calls `spend` for everything that counts
 * @property {boolean} [cors] pages of any site may read the answer. Only for open routes
 * @property {import('zod').ZodType} [params]
 * @property {import('zod').ZodType} [query]
 * @property {import('zod').ZodType} [body]
 */
/** @typedef {{ userId: string, wallet: string, expiresAt: Date }} Session */
/**
 * @typedef {object} Visit
 * @property {Request} request
 * @property {string} origin the page a changing request came from, always one of our own
 * @property {Session | null} session
 * @property {string} visitor who asks, as something that can be compared but not read: the user, or else the
 *   connection. Empty on a route without a limit
 * @property {string} requestId
 * @property {any} params
 * @property {any} query
 * @property {any} body
 * @property {import('./keys.js').Key | null} key only on open routes
 * @property {() => Promise<void>} spend counts one call for the hour, for the key or else for the connection
 * @property {(kind: keyof typeof import('./limits.js').LIMITS) => Promise<void>} limitMore counts for a second
 *   limit: for the user when somebody is signed in, otherwise for the connection
 */

const SAFE = new Set(['GET', 'HEAD']);
const NOTHING = z.strictObject({});

/**
 * @param {object} options
 * @param {ReturnType<typeof import('./router.js').createRouter>} options.router
 * @param {string[]} options.origins the addresses of our own pages
 * @param {string} [options.ipSecret]
 * @param {ReturnType<typeof import('./limits.js').createLimiter>} options.limit
 * @param {import('./db.js').Sql} options.sql
 * @param {ReturnType<typeof import('./auth/cookie.js').sessionCookie>} options.cookie
 */
export function createGuard({ router, origins, ipSecret, limit, sql, cookie }) {
  const own = new Set(origins);

  /** @param {Request} request @returns {Promise<Session | null>} */
  const readSession = async (request) => {
    const token = cookie.read(request);
    const row = token && (await findSession(sql, sha256(token)));
    return row ? { userId: row.user_id, wallet: row.wallet, expiresAt: row.expires_at } : null;
  };

  /**
   * @param {'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} method
   * @param {string} pattern
   * @param {Rules} rules
   * @param {(visit: Visit) => unknown} handler
   */
  return function route(method, pattern, rules, handler) {
    if (rules.cache && rules.session) {
      throw new Error(`${pattern}: an answer for one person must never be in a shared cache`);
    }
    if (rules.cors && !rules.open) {
      throw new Error(`${pattern}: other sites may only read what is open to everybody`);
    }
    if (rules.open && rules.session) {
      throw new Error(`${pattern}: a route for everybody must not look at a session`);
    }
    router.route(
      method,
      pattern,
      async ({ request, url, params, requestId, ip, json: readBody }) => {
        // Browsers send the origin with everything that changes something. SameSite cookies are the other half.
        const origin = request.headers.get('origin') ?? '';
        if (!rules.open && !SAFE.has(request.method) && !own.has(origin)) {
          throw new HttpError(403, 'wrong_origin', 'This can only be done from our own site.');
        }
        if (rules.limit && !ipSecret) {
          throw new HttpError(503, 'not_configured', 'This server is not set up completely yet.');
        }
        const ipHash = ipSecret ? hashIp(ipSecret, ip) : '';
        if (rules.limit) await limit(rules.limit, { ipHash });
        const key = rules.open ? await readKey(request, sql) : null;
        const session = rules.session ? await readSession(request) : null;
        if (rules.session === 'required' && !session) {
          throw new HttpError(401, 'not_signed_in', 'Sign in with your wallet first.');
        }
        if (rules.limit && session) await limit(rules.limit, { userId: session.userId });
        const visit = {
          request,
          origin,
          session,
          visitor: session ? sha256(`user:${session.userId}`).slice(0, 32) : ipHash,
          requestId,
          params: rules.params ? check(rules.params, params, 'path') : {},
          query: check(rules.query ?? NOTHING, readQuery(url.searchParams), 'query'),
          body: rules.body ? check(rules.body, await readBody(), 'body') : undefined,
          key,
          spend: async () => {
            if (key) await limit('tools', { keyId: key.id });
            else if (ipHash) await limit('tools', { ipHash });
          },
          limitMore: async (/** @type {keyof typeof import('./limits.js').LIMITS} */ kind) => {
            if (session) await limit(kind, { userId: session.userId });
            else if (ipHash) await limit(kind, { ipHash });
          },
        };
        const answer = await handler(visit);
        if (!rules.cache || answer instanceof Response) return answer;
        const { fresh, stale } = rules.cache;
        return json(answer, {
          headers: {
            'cache-control': `public, max-age=0, s-maxage=${fresh}, stale-while-revalidate=${stale}`,
          },
        });
      },
      { cors: rules.cors },
    );
  };
}
