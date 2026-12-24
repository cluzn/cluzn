import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createSiweMessage } from 'viem/siwe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate } from '../../db/migrate.js';
import { createChainReader } from '../../server/chain.js';
import { createApp } from '../../server/create-app.js';
import { createDb } from '../../server/db.js';
import { selectChain } from '../../src/config/chain.js';
import { SIGN_IN_STATEMENT } from '../../src/config/sign-in.js';
import { OWNER, createTestDatabase } from './setup.js';

const ORIGIN = 'http://localhost:5173';
const chain = selectChain('testnet');

// Each test has wallets and visitors of its own, so they can all run at the same time.
describe.skipIf(!OWNER)('sign-in', { timeout: 40_000, concurrent: true }, () => {
  /** @type {Awaited<ReturnType<typeof createTestDatabase>>} */
  let place;
  /** @type {import('../../server/db.js').Db} */
  let db;
  /** @type {ReturnType<typeof createApp>} */
  let app;
  // No chain is needed for wallets that are a key. For any other signature this one never answers.
  const { isSignedBy } = createChainReader({ chain, urls: ['http://127.0.0.1:9'] });
  const FROM_A_CONTRACT = '0x1234';
  /** @type {typeof isSignedBy} */
  const ask = async (signed) =>
    // Stands in for a chain on which these wallets are no contracts.
    signed.signature === FROM_A_CONTRACT
      ? isSignedBy(signed)
      : isSignedBy(signed).catch(() => false);

  beforeAll(async () => {
    place = await createTestDatabase();
    await migrate(place.ownerUrl);
    db = createDb(await place.appUrl());
    app = createApp({
      services: {
        db,
        chain,
        reader: { head: vi.fn(), pool: vi.fn(), isSignedBy: ask, controls: vi.fn() },
        deployed: false,
      },
      origins: [ORIGIN],
      ipSecret: 'secret',
      secure: false,
    });
    app.route(
      'GET',
      '/api/private',
      { limit: 'read', session: 'required' },
      ({ session }) => session,
    );
  }, 60_000);
  afterAll(async () => {
    await place?.remove();
  }, 60_000);

  let visitors = 0;
  /** A browser with its own cookies and its own connection. */
  function browser() {
    visitors += 1;
    const ip = `198.51.100.${visitors}`;
    let cookie = '';
    /** @param {string} path @param {unknown} [body] @param {string} [origin] */
    const send = async (path, body, origin = ORIGIN) => {
      const response = await app.handle(
        new Request(ORIGIN + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { cookie, origin, 'content-type': 'application/json', 'user-agent': 'test' },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        { ip },
      );
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return {
        status: response.status,
        set,
        body: await response.json(),
        headers: response.headers,
      };
    };
    return { send, cookie: () => cookie };
  }

  /** @param {ReturnType<typeof browser>} visitor @param {any} [account] @param {object} [change] */
  async function prepare(
    { send },
    account = privateKeyToAccount(generatePrivateKey()),
    change = {},
  ) {
    const { body } = await send('/api/auth/nonce', { address: account.address });
    const message = createSiweMessage({
      address: account.address,
      chainId: chain.id,
      domain: 'localhost:5173',
      uri: ORIGIN,
      version: '1',
      statement: SIGN_IN_STATEMENT,
      nonce: body.nonce,
      issuedAt: new Date(body.issuedAt),
      expirationTime: new Date(body.expirationTime),
      ...change,
    });
    return { account, message, signature: await account.signMessage({ message }) };
  }

  it('opens a session, and keeps only the hash of its token', async () => {
    const visitor = browser();
    expect((await visitor.send('/api/auth/me')).body).toEqual({ address: null, expiresAt: null });
    expect((await visitor.send('/api/private')).body.error.code).toBe('not_signed_in');
    const { account, message, signature } = await prepare(visitor);
    const answer = await visitor.send('/api/auth/verify', { message, signature });
    const wallet = account.address.toLowerCase();
    expect(answer.body.address).toBe(wallet);
    expect(answer.set).toMatch(/HttpOnly; SameSite=Lax$/);
    const days = (Date.parse(answer.body.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeCloseTo(7, 1);

    const me = await visitor.send('/api/auth/me');
    expect(me.body.address).toBe(wallet);
    expect(me.headers.get('cache-control')).toBe('no-store');
    expect((await visitor.send('/api/private')).body.wallet).toBe(wallet);

    const token = visitor.cookie().split('=')[1];
    const rows = await db.sql`
      SELECT s.token_hash, s.user_agent_hash FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE u.wallet = ${wallet}`;
    expect(rows).toEqual([
      { token_hash: expect.stringMatching(/^[0-9a-f]{64}$/), user_agent_hash: expect.any(String) },
    ]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('takes a nonce once, also when two requests arrive together', async () => {
    const visitor = browser();
    const signed = await prepare(visitor);
    const body = { message: signed.message, signature: signed.signature };
    const answers = await Promise.all([
      visitor.send('/api/auth/verify', body),
      visitor.send('/api/auth/verify', body),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 401]);
    expect((await visitor.send('/api/auth/verify', body)).body.error.code).toBe('nonce_used');
  });

  it('refuses a nonce that expired, one of another wallet and one that never was', async () => {
    const visitor = browser();
    const [late, other, made] = await Promise.all([
      prepare(visitor),
      prepare(visitor),
      prepare(visitor, undefined, { nonce: 'cd'.repeat(16) }),
    ]);
    await db.sql`
      UPDATE auth_nonces SET issued_at = now() - interval '10 minutes', expires_at = now() - interval '1 second'
      WHERE wallet = ${late.account.address.toLowerCase()}`;
    const thief = privateKeyToAccount(generatePrivateKey());
    const stolen = other.message.replace(other.account.address, thief.address);
    const tries = [
      late,
      made,
      { message: stolen, signature: await thief.signMessage({ message: stolen }) },
    ];
    const answers = await Promise.all(
      tries.map(({ message, signature }) =>
        visitor.send('/api/auth/verify', { message, signature }),
      ),
    );
    expect(answers.map(({ body }) => body.error.code)).toEqual(Array(3).fill('nonce_used'));
    expect(answers.every(({ set }) => set === null)).toBe(true);
  });

  it('refuses a wrong signer and a changed message, and the nonce is gone afterwards', async () => {
    const visitor = browser();
    const [first, second] = await Promise.all([prepare(visitor), prepare(visitor)]);
    const wrong = await visitor.send('/api/auth/verify', {
      message: first.message,
      signature: second.signature,
    });
    expect(wrong.body.error.code).toBe('wrong_signature');
    const again = await visitor.send('/api/auth/verify', {
      message: first.message,
      signature: first.signature,
    });
    expect(again.body.error.code).toBe('nonce_used');

    const changed = second.message.replace('Chain ID: 46630', 'Chain ID: 1');
    const answer = await visitor.send('/api/auth/verify', {
      message: changed,
      signature: second.signature,
    });
    expect(answer).toMatchObject({ status: 401, body: { error: { code: 'sign_in_refused' } } });
  });

  it('says so when the chain is needed and does not answer', async () => {
    const visitor = browser();
    const { message } = await prepare(visitor);
    const answer = await visitor.send('/api/auth/verify', { message, signature: FROM_A_CONTRACT });
    expect(answer).toMatchObject({ status: 503, body: { error: { code: 'chain_unavailable' } } });
  });

  it('refuses wrong input and requests from other sites', async () => {
    const visitor = browser();
    const { message, signature } = await prepare(visitor);
    const answers = await Promise.all([
      visitor.send('/api/auth/nonce', { address: '0x1' }),
      visitor.send('/api/auth/nonce', { address: `0x${'1'.repeat(40)}`, admin: true }),
      visitor.send('/api/auth/verify', { message, signature: 'x' }),
      visitor.send('/api/auth/verify', { message, signature }, 'https://evil.example'),
      visitor.send('/api/auth/logout', {}, 'https://evil.example'),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([400, 400, 400, 403, 403]);
  });

  it('ends when it expires, on sign-out, and everywhere at once', async () => {
    const [phone, laptop] = [browser(), browser()];
    const account = privateKeyToAccount(generatePrivateKey());
    const wallet = account.address.toLowerCase();
    const signIn = async (/** @type {ReturnType<typeof browser>} */ visitor) => {
      const { message, signature } = await prepare(visitor, account);
      await visitor.send('/api/auth/verify', { message, signature });
    };
    const who = async (/** @type {ReturnType<typeof browser>} */ visitor) =>
      (await visitor.send('/api/auth/me')).body.address;

    await Promise.all([signIn(phone), signIn(laptop)]);
    expect(await Promise.all([who(phone), who(laptop)])).toEqual([wallet, wallet]);

    const stolen = phone.cookie();
    const out = await phone.send('/api/auth/logout', {});
    expect(out.set).toMatch(/^cluzn-local=; Max-Age=0/);
    expect(await Promise.all([who(phone), who(laptop)])).toEqual([null, wallet]);
    // The old cookie is worthless, not only forgotten by the browser.
    const response = await app.handle(
      new Request(`${ORIGIN}/api/auth/me`, { headers: { cookie: stolen } }),
      { ip: '198.51.100.200' },
    );
    expect((await response.json()).address).toBeNull();

    await signIn(phone);
    await laptop.send('/api/auth/logout-all', {});
    expect(await Promise.all([who(phone), who(laptop)])).toEqual([null, null]);
    expect((await laptop.send('/api/auth/logout-all', {})).status).toBe(401);

    await signIn(phone);
    await db.sql`
      UPDATE sessions SET created_at = now() - interval '8 days', expires_at = now() - interval '1 second'
      WHERE revoked_at IS NULL AND user_id = (SELECT id FROM users WHERE wallet = ${wallet})`;
    expect(await who(phone)).toBeNull();

    const trail = await db.sql`SELECT action FROM audit_log WHERE actor = ${wallet} ORDER BY id`;
    expect(trail.map(({ action }) => action).sort()).toEqual([
      ...Array(4).fill('auth.sign_in'),
      'auth.sign_out',
      'auth.sign_out_all',
    ]);
  });
});
