// A small router on the standard Request and Response objects, so that the same code runs in Node
// and on Vercel.
import { randomUUID } from 'node:crypto';
import { readJson } from './body.js';
import { HttpError } from './errors.js';

/**
 * @typedef {object} Context
 * @property {Request} request
 * @property {URL} url
 * @property {Record<string, string>} params
 * @property {string} requestId
 * @property {string} ip as the server in front of us saw it, or an empty text
 * @property {() => Promise<unknown>} json reads the body, at most 64 KB
 */
/** @typedef {(context: Context) => unknown} Handler returns a Response, or a value to send as JSON */
/** @typedef {{ method: string, segments: string[], handler: Handler, cors: boolean }} Route */

/** Any page may read these answers. Cookies are never part of it: browsers refuse them together with `*`. */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'retry-after, x-request-id',
};

/**
 * @param {unknown} data
 * @param {ResponseInit} [init]
 */
export function json(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  // Amounts leave as strings, because JSON numbers lose digits.
  const text = JSON.stringify(data ?? null, (_key, value) =>
    typeof value === 'bigint' ? value.toString() : value,
  );
  return new Response(text, { ...init, headers });
}

/** @param {string} path */
const split = (path) => path.split('/').slice(1);

/**
 * @param {string[]} pattern
 * @param {string[]} path
 * @returns {Record<string, string> | null} the raw parameters, or null when the path does not fit
 */
function match(pattern, path) {
  if (pattern.length !== path.length) return null;
  /** @type {Record<string, string>} */
  const params = {};
  for (const [i, part] of pattern.entries()) {
    if (part.startsWith(':')) {
      if (path[i] === '') return null;
      params[part.slice(1)] = path[i];
    } else if (part !== path[i]) return null;
  }
  return params;
}

/** @param {Record<string, string>} params */
function decode(params) {
  try {
    return Object.fromEntries(
      Object.entries(params).map(([name, value]) => [name, decodeURIComponent(value)]),
    );
  } catch {
    throw new HttpError(400, 'invalid_path', 'The address contains characters we cannot read.');
  }
}

/**
 * @param {object} [options]
 * @param {(details: { requestId: string, method: string, path: string, error: unknown }) => void} [options.logError]
 * @param {Record<string, string>} [options.headers] go with every answer, also with errors
 */
export function createRouter({
  logError = (details) => console.error(details),
  headers: always = {},
} = {}) {
  /** @type {Route[]} */
  const routes = [];

  /** What fits the address, whatever the method. @param {URL} url */
  const fitting = (url) => {
    const path = split(url.pathname);
    return routes.flatMap((route) => {
      const params = match(route.segments, path);
      return params ? [{ route, params }] : [];
    });
  };

  /** @param {Request} request @param {ReturnType<typeof fitting>} fits */
  const find = (request, fits) => {
    // HEAD asks what GET would answer, without the body.
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    const allowed = new Set();
    for (const { route, params } of fits) {
      if (route.method === method) return { handler: route.handler, params: decode(params) };
      allowed.add(route.method);
      if (route.method === 'GET') allowed.add('HEAD');
    }
    if (allowed.size === 0) throw new HttpError(404, 'not_found', 'There is nothing here.');
    throw new HttpError(405, 'method_not_allowed', `${request.method} is not possible here.`, {
      allow: [...allowed].join(', '),
    });
  };

  /** The question of a browser before it lets a page of somebody else ask. @param {ReturnType<typeof fitting>} fits */
  const preflight = (fits) =>
    new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-methods': fits.map(({ route }) => route.method).join(', '),
        'access-control-allow-headers': 'authorization, content-type',
        'access-control-max-age': '86400',
      },
    });

  /** @param {unknown} error @param {Request} request @param {URL} url @param {string} requestId */
  const toResponse = (error, request, url, requestId) => {
    if (error instanceof HttpError) {
      const { status, code, message, headers } = error;
      return json({ error: { code, message, requestId } }, { status, headers });
    }
    // The details stay here. The visitor gets the request id, which finds them in the log.
    logError({ requestId, method: request.method, path: url.pathname, error });
    const message = 'Something went wrong on our side. Please try again.';
    return json({ error: { code: 'internal', message, requestId } }, { status: 500 });
  };

  return {
    /**
     * @param {string} method
     * @param {string} pattern for example /api/public/agents/:id
     * @param {Handler} handler
     * @param {{ cors?: boolean }} [options] cors: pages of any site may ask
     */
    route(method, pattern, handler, { cors = false } = {}) {
      routes.push({ method: method.toUpperCase(), segments: split(pattern), handler, cors });
    },

    /** @param {Request} request @param {{ ip?: string | null }} [from] @returns {Promise<Response>} */
    async handle(request, { ip } = {}) {
      const requestId = randomUUID();
      const url = new URL(request.url);
      const fits = fitting(url);
      const cors = fits.length > 0 && fits.every(({ route }) => route.cors);
      let response;
      try {
        if (cors && request.method === 'OPTIONS') response = preflight(fits);
        else {
          const { handler, params } = find(request, fits);
          const context = {
            request,
            url,
            params,
            requestId,
            ip: ip ?? '',
            json: () => readJson(request),
          };
          const result = await handler(context);
          response = result instanceof Response ? result : json(result);
        }
      } catch (error) {
        response = toResponse(error, request, url, requestId);
      }
      // A new object, because some responses, such as redirects, have locked headers.
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries({ ...always, ...(cors && CORS) })) {
        headers.set(name, value);
      }
      headers.set('x-request-id', requestId);
      const { status, statusText } = response;
      const body = request.method === 'HEAD' ? null : response.body;
      return new Response(body, { status, statusText, headers });
    },
  };
}
