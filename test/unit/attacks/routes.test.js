// Every way into the API, taken from the API itself. A new route is checked without anybody thinking of it.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../server/create-app.js';
import { fakeServices } from '../../services.js';

/** @typedef {{ method: string, pattern: string, rules: import('../../../server/guard.js').Rules }} Entry */

const seen = vi.hoisted(() => /** @type {any[]} */ ([]));
vi.mock('../../../server/guard.js', async (load) => {
  const real = /** @type {typeof import('../../../server/guard.js')} */ (await load());
  return {
    ...real,
    createGuard: (/** @type {any} */ options) => {
      const route = real.createGuard(options);
      return (
        /** @type {any} */ method,
        /** @type {any} */ pattern,
        /** @type {any} */ rules,
        /** @type {any} */ handler,
      ) => {
        seen.push({ method, pattern, rules });
        return route(method, pattern, rules, handler);
      };
    },
  };
});

const SITE = 'https://cluzn.example';
const sql = vi.fn(async () => [{ count: 1, wait: 60 }]);
const { handle } = createApp({
  services: fakeServices({ db: /** @type {any} */ ({ sql, tx: vi.fn() }), deployed: true }),
  origins: [SITE],
  ipSecret: 'secret',
  router: { logError: vi.fn() },
});
/** @type {Entry[]} */
const entries = seen;
const changes = entries.filter(({ method }) => method !== 'GET');
/** @param {Entry} entry @param {Record<string, string>} headers */
const send = ({ method, pattern }, headers) =>
  handle(
    new Request(SITE + pattern.replaceAll(/:\w+/g, '1'), {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: method === 'GET' ? undefined : '{}',
    }),
    { ip: '203.0.113.9' },
  );

describe('every route', () => {
  it('has a limit, except the one that does nothing', () => {
    expect(entries.length).toBeGreaterThan(30);
    const free = entries.filter(({ rules }) => rules.limit === null);
    expect(free.map(({ pattern }) => pattern)).toEqual(['/api/health']);
  });

  it('that changes something is closed to other sites, or knows nobody', async () => {
    for (const entry of changes) {
      if (entry.rules.open) {
        // It does not look at cookies, so another site has nothing to gain from it.
        expect(entry.rules.session, entry.pattern).toBeUndefined();
        continue;
      }
      for (const origin of ['https://evil.example', 'null']) {
        const response = await send(entry, { origin });
        expect(response.status, `${entry.method} ${entry.pattern}`).toBe(403);
      }
    }
  });

  it('for one person asks who that is, before anything else happens', async () => {
    const personal = entries.filter(({ rules }) => rules.session === 'required');
    expect(personal.length).toBeGreaterThan(15);
    for (const entry of personal) {
      const response = await send(entry, { origin: SITE, cookie: '__Host-cluzn=wrong' });
      // 400 is an id that cannot exist. Nothing was looked up for it.
      expect([400, 401], `${entry.method} ${entry.pattern}`).toContain(response.status);
    }
    const open = entries.filter(
      ({ pattern, rules }) => pattern.startsWith('/api/operator') && rules.session !== 'required',
    );
    expect(open).toEqual([]);
  });

  it('is explained in docs/SECURITY.md', () => {
    const text = readFileSync('docs/SECURITY.md', 'utf8');
    const missing = entries.filter(
      ({ method, pattern }) => !text.includes(`\`${method} ${pattern}\``),
    );
    expect(missing.map(({ method, pattern }) => `${method} ${pattern}`)).toEqual([]);
  });
});
