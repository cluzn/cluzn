// What happens around every route: where the request comes from, how often, and what is in it. A route
// says what it needs and cannot forget a check.
import { z } from 'zod';
import { hashIp } from './client-ip.js';
import { HttpError } from './errors.js';
import { json } from './router.js';
import { check, readQuery } from './validate.js';

/**
 * @typedef {object} Rules
 * @property {keyof typeof import('./limits.js').LIMITS | null} limit null only for a route that does no work
 * @property {{ fresh: number, stale: number }} [cache] seconds in which Vercel answers by itself, and in
 *   which it may still send the old answer while it fetches a new one
 * @property {import('zod').ZodType} [params]
 * @property {import('zod').ZodType} [query]
 * @property {import('zod').ZodType} [body]
 */
/**
 * @typedef {object} Visit
 * @property {Request} request
 * @property {string} requestId
 * @property {any} params
 * @property {any} query
 * @property {any} body
 */

const SAFE = new Set(['GET', 'HEAD']);
const NOTHING = z.strictObject({});

/**
 * @param {object} options
 * @param {ReturnType<typeof import('./router.js').createRouter>} options.router
 * @param {string[]} options.origins the addresses of our own pages
 * @param {string} [options.ipSecret]
 * @param {ReturnType<typeof import('./limits.js').createLimiter>} options.limit
 */
export function createGuard({ router, origins, ipSecret, limit }) {
  const own = new Set(origins);

  /**
   * @param {'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} method
   * @param {string} pattern
   * @param {Rules} rules
   * @param {(visit: Visit) => unknown} handler
   */
  return function route(method, pattern, rules, handler) {
    router.route(
      method,
      pattern,
      async ({ request, url, params, requestId, ip, json: readBody }) => {
        // Browsers send the origin with everything that changes something. SameSite cookies are the other half.
        if (!SAFE.has(request.method) && !own.has(request.headers.get('origin') ?? '')) {
          throw new HttpError(403, 'wrong_origin', 'This can only be done from our own site.');
        }
        if (rules.limit) {
          if (!ipSecret) {
            throw new HttpError(503, 'not_configured', 'This server is not set up completely yet.');
          }
          await limit(rules.limit, { ipHash: hashIp(ipSecret, ip) });
        }
        const visit = {
          request,
          requestId,
          params: rules.params ? check(rules.params, params, 'path') : {},
          query: check(rules.query ?? NOTHING, readQuery(url.searchParams), 'query'),
          body: rules.body ? check(rules.body, await readBody(), 'body') : undefined,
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
    );
  };
}
