import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { checkHistory } from '../../db/migrate.js';
import { audit } from '../../server/audit.js';
import { readPoolView } from '../../server/chain.js';
import { hashIp, networkOf } from '../../server/client-ip.js';
import { createApp } from '../../server/create-app.js';
import { compile, part, withoutSecrets } from '../../server/db.js';
import { HttpError } from '../../server/errors.js';
import { API_HEADERS, PAGE_HEADERS } from '../../server/headers.js';
import { createLimiter } from '../../server/limits.js';
import { selectChain } from '../../src/config/chain.js';

const SITE = 'https://cluzn.example';

/** An API without a database. @param {{ sql?: any, ipSecret?: string }} [options] */
function start({ sql = vi.fn(async () => [{ count: 1, wait: 60 }]), ipSecret = 'secret' } = {}) {
  const logError = vi.fn();
  const { handle, route } = createApp({
    services: {
      db: { sql, tx: vi.fn() },
      chain: selectChain('testnet'),
      reader: { head: vi.fn(), pool: vi.fn(), isSignedBy: vi.fn(), controls: vi.fn() },
      deployed: false,
    },
    origins: [SITE],
    ipSecret,
    router: { logError },
  });
  const send = (/** @type {string} */ path, /** @type {RequestInit} */ init = {}) =>
    handle(new Request(SITE + path, init), { ip: '203.0.113.9' });
  return { send, route, sql, logError };
}

describe('statements', () => {
  it('turn every value into a parameter, also in nested parts', () => {
    const where = part`name = ${"x' OR 1=1"} AND id > ${3}`;
    const run = (/** @type {TemplateStringsArray} */ strings, /** @type {unknown[]} */ ...values) =>
      compile({ strings, values });
    expect(run`SELECT * FROM t WHERE ${where} LIMIT ${5}`).toEqual({
      text: 'SELECT * FROM t WHERE name = $1 AND id > $2 LIMIT $3',
      params: ["x' OR 1=1", 3, 5],
    });
  });

  it('never let an address or a password into an error', () => {
    const { message } = withoutSecrets(
      new Error('cannot use postgresql://me:npg_abc@host/db with npg_abc'),
    );
    expect(message).toBe('cannot use [address] with [password]');
    expect(withoutSecrets({ type: 'error' }).message).toBe(
      'The connection to the database failed.',
    );
  });
});

describe('history of migrations', () => {
  const file = (/** @type {string} */ name, sha256 = name) => ({ name, sha256 });
  const files = [file('1'), file('2'), file('3')];

  it('counts what has run', () => {
    expect(checkHistory(files, [])).toBe(0);
    expect(checkHistory(files, [file('1'), file('2')])).toBe(2);
  });

  it('refuses files that changed, are gone, or were put in between', () => {
    expect(() => checkHistory(files, [file('1', 'other')])).toThrow('1 was changed');
    expect(() => checkHistory(files, [file('0')])).toThrow('the file is gone');
    expect(() => checkHistory(files, [file('1'), file('3')])).toThrow('2 comes before 3');
  });
});

describe('address of a visitor', () => {
  it('counts a whole IPv6 connection as one', () => {
    expect(networkOf('203.0.113.9')).toBe('203.0.113.9');
    expect(networkOf('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(networkOf('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
    expect(networkOf('2001:DB8:1:2::9')).toBe('2001:db8:1:2');
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
    expect(networkOf('fe80::1%eth0')).toBe('fe80:0:0:0');
    expect(networkOf('::1')).toBe('0:0:0:0');
    expect(networkOf('64:ff9b::192.0.2.1')).toBe('64:ff9b:0:0');
    expect(networkOf('203.0.113.9, 10.0.0.1')).toBe('unknown');
  });

  it('is stored as a keyed hash', () => {
    expect(hashIp('a', '203.0.113.9')).toMatch(/^[0-9a-f]{32}$/);
    expect(hashIp('a', '203.0.113.9')).not.toBe(hashIp('b', '203.0.113.9'));
  });
});

describe('limits', () => {
  const full = async () => [{ count: 10_000, wait: 42 }];
  const broken = async () => {
    throw new HttpError(503, 'database_unavailable', 'asleep');
  };

  it('refuse with the time to wait', async () => {
    const { send } = start({ sql: full });
    const response = await send('/api/public/contracts');
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('42');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('count the connection and the user apart', async () => {
    const sql = vi.fn(async () => [{ count: 1, wait: 60 }]);
    await createLimiter({ sql, random: () => 1 })('write', { ipHash: 'h', userId: 'u' });
    expect(sql.mock.calls.map((/** @type {any[]} */ call) => call[1])).toEqual([
      'write:ip:h',
      'write:user:u',
    ]);
  });

  it('let reads through when the counter is down, and nothing else', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sql = vi.fn(broken);
    let now = 0;
    const limit = createLimiter({ sql, clock: () => now });
    await limit('read', { ipHash: 'h' });
    await limit('read', { ipHash: 'h' });
    expect(sql).toHaveBeenCalledTimes(1);
    now = 11_000;
    await limit('read', { ipHash: 'h' });
    expect(sql).toHaveBeenCalledTimes(2);
    for (const kind of /** @type {('auth' | 'ai' | 'write')[]} */ (['auth', 'ai', 'write'])) {
      await expect(limit(kind, { ipHash: 'h' })).rejects.toMatchObject({ status: 503 });
    }
  });

  it('do not answer without a secret to hide addresses with', async () => {
    const { send } = start({ ipSecret: '' });
    expect((await send('/api/public/contracts')).status).toBe(503);
    expect((await send('/api/health')).status).toBe(200);
  });
});

describe('around every route', () => {
  const open = () => {
    const app = start();
    const handler = vi.fn(({ body }) => body);
    const body = z.strictObject({ name: z.string().max(5) });
    app.route('POST', '/api/thing', { limit: 'write', body }, handler);
    const post = (/** @type {unknown} */ data, /** @type {Record<string, string>} */ headers) =>
      app.send('/api/thing', {
        method: 'POST',
        body: JSON.stringify(data),
        headers: { 'content-type': 'application/json', ...headers },
      });
    return { ...app, handler, post };
  };

  it('puts each security header on every answer, also on errors', async () => {
    const { send, route } = start();
    route('GET', '/api/broken', { limit: null }, () => {
      throw new Error('SELECT secret FROM users at /srv/x.js');
    });
    for (const path of ['/api/health', '/api/public/contracts', '/api/nothing', '/api/broken']) {
      const response = await send(path);
      for (const [name, value] of Object.entries(API_HEADERS)) {
        expect(response.headers.get(name), `${path} ${name}`).toBe(value);
      }
      expect(await response.text()).not.toMatch(/SELECT|srv/);
    }
  });

  it('changes nothing for a request from another site', async () => {
    const { post, handler, sql } = open();
    for (const origin of ['https://evil.example', 'null', `${SITE}.evil.example`, '']) {
      const response = await post({ name: 'a' }, origin ? { origin } : {});
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe('wrong_origin');
    }
    expect(handler).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
    expect((await post({ name: 'a' }, { origin: SITE })).status).toBe(200);
  });

  it('refuses unknown fields and says what is wrong', async () => {
    const { post, handler } = open();
    const answer = async (/** @type {unknown} */ data) => {
      const response = await post(data, { origin: SITE });
      expect(response.status).toBe(400);
      return (await response.json()).error.message;
    };
    expect(await answer({ name: 'a', admin: true })).toMatch(/^Check the body\. .*admin/);
    expect(await answer({ name: 'too long' })).toMatch(/name: /);
    expect(await answer([])).toMatch(/object/);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('audit log', () => {
  it('takes only known actions and no secrets', async () => {
    const sql = vi.fn(async () => []);
    await audit('operator.grant_starter', { sql, actor: '0x1', detail: { line: 4 } });
    expect(sql).toHaveBeenCalledTimes(1);
    await expect(audit('something.else', { sql })).rejects.toThrow('Unknown action');
    await expect(audit('key.create', { sql, detail: { apiToken: 'x' } })).rejects.toThrow(
      'apiToken',
    );
    expect(sql).toHaveBeenCalledTimes(1);
  });
});

describe('headers of the pages', () => {
  it('are the same on Vercel as here', () => {
    const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8'));
    const pages = headers.find((/** @type {any} */ { source }) => source === '/((?!api/).*)');
    expect(
      Object.fromEntries(pages.headers.map((/** @type {any} */ { key, value }) => [key, value])),
    ).toEqual(PAGE_HEADERS);
  });

  it('allow no inline script and no framing', () => {
    const csp = PAGE_HEADERS['content-security-policy'];
    expect(csp).toMatch(/script-src 'self';/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/ \*|https:[ ;]|unsafe-eval/);
  });

  it('each host is explained in docs/SECURITY.md', () => {
    const text = readFileSync('docs/SECURITY.md', 'utf8');
    for (const [host] of PAGE_HEADERS['content-security-policy'].matchAll(
      /(https|wss):\/\/[\w.-]+/g,
    )) {
      expect(text).toContain(host);
    }
  });
});

describe('names from the contracts', () => {
  const abi = (/** @type {string} */ name) => JSON.parse(readFileSync(`abi/${name}.json`, 'utf8'));

  it('the events that the routes read exist with these values', () => {
    /** @type {[string, string, string[]][]} */
    const used = [
      ['CluznPool', 'Drawn', ['agentId', 'amount']],
      ['CluznPool', 'Repaid', ['agentId', 'amount']],
      ['CluznPool', 'LineOpened', ['agentId', 'limit']],
      ['CluznCompute', 'Bought', ['minutes_']],
      ['CluznCompute', 'TermSet', ['termDays', 'allowed', 'premiumBps']],
      ['CluznBurner', 'BoughtAndBurnt', ['clznBurnt']],
    ];
    for (const [contract, event, values] of used) {
      const found = abi(contract).find(
        (/** @type {any} */ item) => item.type === 'event' && item.name === event,
      );
      const names = found.inputs.map((/** @type {any} */ { name }) => name);
      expect(names).toEqual(expect.arrayContaining(values));
    }
  });

  it('the view of the pool has every number that is passed on', () => {
    const { outputs } = abi('CluznLens').find((/** @type {any} */ { name }) => name === 'poolView');
    const view = Object.fromEntries(
      outputs[0].components.map((/** @type {any} */ { name, type }) => [
        name,
        type === 'bool' ? false : 5n,
      ]),
    );
    for (const value of Object.values(readPoolView(view))) {
      expect([5n, 5, false]).toContain(value);
    }
  });
});
