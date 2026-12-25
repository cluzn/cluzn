// The door for programs of other people: open to every origin, blind to cookies, and described by its schemas.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/create-app.js';
import { TOOLS } from '../../server/tools/index.js';
import { fakeServices } from '../services.js';

const SITE = 'https://site.test';
const ELSEWHERE = 'https://elsewhere.test';

/** @type {ReturnType<typeof vi.fn>} */
let sql;
beforeEach(() => {
  const state = { last_block: '1', head_block: '1', updated_at: new Date(0) };
  sql = vi.fn(async (/** @type {TemplateStringsArray} */ strings) => {
    const text = strings.join('');
    if (text.includes('rate_limits')) return [{ count: 1, wait: 60 }];
    if (text.includes('AS total')) return [{ total: 0 }];
    return text.includes('indexer_state') ? [state] : [];
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

/** @param {string} path @param {RequestInit} [init] */
function visit(path, init) {
  const { handle } = createApp({
    services: fakeServices({ db: /** @type {any} */ ({ sql }), deployed: true }),
    origins: [SITE],
    ipSecret: 'test',
    secure: false,
  });
  return handle(new Request(`${SITE}${path}`, init), { ip: '198.51.100.1' });
}
const post = (/** @type {string} */ name, /** @type {unknown} */ body, headers = {}) =>
  visit(`/api/v1/tools/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ELSEWHERE, ...headers },
    body: JSON.stringify(body),
  });

describe('the public API', () => {
  it('can be read from every page, without cookies', async () => {
    const answers = [
      await visit('/api/v1/openapi.json', { headers: { origin: ELSEWHERE } }),
      await post('cluzn_find_agent', { query: 'Atlas' }, { cookie: '__Host-cluzn=stolen' }),
      await post('cluzn_nothing', {}),
    ];
    for (const { headers } of answers) {
      expect(headers.get('access-control-allow-origin')).toBe('*');
      expect(headers.get('access-control-allow-credentials')).toBeNull();
      expect(headers.get('set-cookie')).toBeNull();
    }
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 404]);
    const asked = sql.mock.calls.map(([strings]) => strings.join('')).join();
    expect(asked).not.toContain('sessions');
  });

  it('answers the question a browser asks first', async () => {
    const answer = await visit('/api/v1/tools/cluzn_gpu_prices', {
      method: 'OPTIONS',
      headers: { origin: ELSEWHERE, 'access-control-request-method': 'POST' },
    });
    expect(answer.status).toBe(204);
    expect(answer.headers.get('access-control-allow-methods')).toContain('POST');
    expect(answer.headers.get('access-control-allow-headers')).toMatch(/authorization/);
  });

  it('keeps every other route closed', async () => {
    for (const path of ['/api/keys', '/api/health', '/api/auth/me', '/api/mcp']) {
      const first = await visit(path, { method: 'OPTIONS', headers: { origin: ELSEWHERE } });
      expect(first.status, path).not.toBe(204);
      const { headers } = await visit(path, { headers: { origin: ELSEWHERE } });
      expect(headers.get('access-control-allow-origin'), path).toBeNull();
    }
  });

  it('takes input as JSON or as a query, and says what is wrong with it', async () => {
    const wrong = await post('cluzn_quote_line', { amount: '-1' });
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.message).toContain('amount');
    const query = await visit('/api/v1/tools/cluzn_quote_line?amount=a&x=1');
    expect(query.status).toBe(400);
    expect((await visit('/api/v1/tools/cluzn_find_agent?query=Atlas')).status).toBe(200);
  });

  it('is described by the same schemas', async () => {
    const api = await (await visit('/api/v1/openapi.json')).json();
    expect(api.openapi).toBe('3.1.0');
    expect(Object.keys(api.paths)).toHaveLength(TOOLS.length);
    /** @type {string[]} */
    const ids = [];
    for (const { name } of TOOLS) {
      const { get, post: send } = api.paths[`/api/v1/tools/${name}`];
      ids.push(get.operationId, send.operationId);
      expect(send.requestBody.content['application/json'].schema.type).toBe('object');
      expect(send.responses['200'].content['application/json'].schema).toBeTruthy();
      expect(send.responses).toHaveProperty('429');
    }
    expect(new Set(ids).size).toBe(TOOLS.length * 2);
    // Everything that is pointed at exists.
    for (const [, name] of JSON.stringify(api).matchAll(/"#\/components\/([\w/]+)"/g)) {
      const target = name
        .split('/')
        .reduce((/** @type {any} */ at, key) => at?.[key], api.components);
      expect(target, name).toBeTruthy();
    }
  });
});
