// API keys over HTTP with a database: shown once, stored only as a hash, and dead as soon as they are revoked.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../../server/auth/cookie.js';
import { ALICE, BOB, CAROL, startConsole } from './console.js';
import { OWNER } from './setup.js';

describe.skipIf(!OWNER)('API keys', { timeout: 60_000 }, () => {
  /** @type {import('./console.js').Console} */
  let api;
  beforeAll(async () => {
    api = await startConsole();
  }, 60_000);
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterAll(() => api?.remove(), 60_000);

  /** @param {string} wallet @param {object} [body] */
  const create = (wallet, body = { name: 'Atlas', scopes: ['read'] }) =>
    api.ask(wallet, '/keys', body);
  /** @param {string | null} wallet @param {string} id */
  const revoke = (wallet, id) =>
    api.ask(wallet, `/keys/${id}`, undefined, {}, { method: 'DELETE' });
  /** @param {string} key */
  const use = (key, body = { query: 'nobody' }) =>
    api.ask(null, '/v1/tools/cluzn_find_agent', body, {}, { key });

  it('belong to somebody who is signed in', async () => {
    const answers = [await api.ask(null, '/keys'), await revoke(null, crypto.randomUUID())];
    expect(answers.map(({ status }) => status)).toEqual([401, 401]);
  });

  it('are shown once, and only their hash is stored', async () => {
    const { status, body } = await create(ALICE, { name: ' Atlas ', scopes: ['prepare', 'read'] });
    expect(status).toBe(200);
    const { key, secret } = body;
    expect(secret).toMatch(/^clz_[\w-]{43}$/);
    expect(key).toMatchObject({
      name: 'Atlas',
      prefix: secret.slice(0, 10),
      scopes: ['read', 'prepare'],
      lastUsedAt: null,
      revokedAt: null,
    });
    const [row] = await api.db.sql`SELECT * FROM api_keys WHERE id = ${key.id}::uuid`;
    expect(row.key_hash).toBe(sha256(secret));
    expect(JSON.stringify(row)).not.toContain(secret);
    const list = await api.ask(ALICE, '/keys');
    expect(list.body.keys).toEqual([key]);
    expect(JSON.stringify(list.body)).not.toContain(row.key_hash);
    const trail = await api.db.sql`SELECT * FROM audit_log WHERE action = 'key.create'`;
    expect(trail).toHaveLength(1);
    expect(JSON.stringify(trail)).not.toContain(secret);
    expect((await api.ask(BOB, '/keys')).body.keys).toEqual([]);
  });

  it('refuse a bad name, unknown scopes, and a key that could not read', async () => {
    for (const body of [
      { name: '', scopes: ['read'] },
      { name: 'x'.repeat(65), scopes: ['read'] },
      { name: 'a', scopes: ['prepare'] },
      { name: 'a', scopes: ['read', 'sign'] },
      { name: 'a', scopes: ['read'], userId: '1' },
    ]) {
      expect((await create(BOB, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it('work until they are revoked, by their owner only', async () => {
    const { key, secret } = (await create(BOB)).body;
    expect((await use(secret)).status).toBe(200);
    const [listed] = (await api.ask(BOB, '/keys')).body.keys;
    expect(Date.parse(listed.lastUsedAt)).toBeGreaterThan(Date.now() - 120_000);

    expect((await revoke(ALICE, key.id)).body.error.code).toBe('key_not_found');
    expect((await use(secret)).status).toBe(200);
    expect((await revoke(BOB, key.id)).body).toEqual({ revoked: true });
    const refused = await use(secret);
    expect(refused.status).toBe(401);
    expect(refused.body.error).toMatchObject({ code: 'wrong_key' });
    expect((await revoke(BOB, key.id)).status).toBe(404);
    expect((await api.ask(BOB, '/keys')).body.keys[0].revokedAt).not.toBeNull();
  });

  it('are never more than ten that work, also when asked for at once', async () => {
    const wallet = CAROL;
    await api.db.sql`
      INSERT INTO api_keys (user_id, name, prefix, key_hash, scopes)
      SELECT id, 'old', 'clz_000000', md5(n::text) || md5(n::text), ARRAY['read']
      FROM users, generate_series(1, 9) AS n WHERE wallet = ${wallet}`;
    const answers = await Promise.all([create(wallet), create(wallet), create(wallet)]);
    const made = answers.filter(({ status }) => status === 200);
    expect(made).toHaveLength(1);
    const refused = answers.filter(({ status }) => status !== 200);
    expect(refused.map(({ body }) => body.error.code)).toEqual(['too_many_keys', 'too_many_keys']);
    await revoke(wallet, made[0].body.key.id);
    expect((await create(wallet)).status).toBe(200);
  });
});
