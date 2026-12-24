import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate } from '../../db/migrate.js';
import { newToken, sha256 } from '../../server/auth/cookie.js';
import { createApp } from '../../server/create-app.js';
import { createDb } from '../../server/db.js';
import { addSession } from '../../server/repo/auth.js';
import { selectChain } from '../../src/config/chain.js';
import { OWNER, createTestDatabase } from './setup.js';

const ORIGIN = 'http://localhost:5173';
const ALICE = `0x${'a1'.repeat(20)}`;
const BOB = `0x${'b0'.repeat(20)}`;
const PURPOSE = `The agent buys weather data and sells forecasts. '); DROP TABLE users; --`;

describe.skipIf(!OWNER)('starter requests', { timeout: 30_000 }, () => {
  /** @type {Awaited<ReturnType<typeof createTestDatabase>>} */
  let place;
  /** @type {import('../../server/db.js').Db} */
  let db;
  /** @type {Record<string, string>} */
  const cookies = {};
  // Alice has the agents 1 and 2. The real question to the chain is tested in test/chain.
  const controls = vi.fn(async (wallet, id) => wallet === ALICE && id < 3n);

  beforeAll(async () => {
    place = await createTestDatabase();
    await migrate(place.ownerUrl);
    db = createDb(await place.appUrl());
    for (const wallet of [ALICE, BOB]) {
      const token = newToken();
      await addSession(db.sql, {
        wallet,
        tokenHash: sha256(token),
        userAgentHash: null,
        seconds: 600,
      });
      cookies[wallet] = `cluzn-local=${token}`;
    }
  }, 60_000);
  afterAll(async () => {
    await place?.remove();
  }, 60_000);

  /** @param {string | null} wallet @param {string} path @param {unknown} [body] @param {boolean} [deployed] */
  async function ask(wallet, path, body, deployed = true) {
    const { handle } = createApp({
      services: {
        db,
        chain: selectChain('testnet'),
        reader: { head: vi.fn(), pool: vi.fn(), isSignedBy: vi.fn(), controls },
        deployed,
      },
      origins: [ORIGIN],
      ipSecret: 'secret',
      secure: false,
    });
    const response = await handle(
      new Request(`${ORIGIN}/api/starter-requests${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          cookie: wallet ? cookies[wallet] : '',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      { ip: '198.51.100.7' },
    );
    return { status: response.status, body: await response.json() };
  }

  it('saves one request of an agent, and shows it to its owner', async () => {
    expect((await ask(ALICE, '?agent=1')).body).toEqual({ request: null });
    const saved = await ask(ALICE, '', { agentId: '1', purpose: PURPOSE });
    expect(saved).toMatchObject({ status: 200, body: { request: { status: 'waiting' } } });
    expect((await ask(ALICE, '?agent=1')).body).toEqual(saved.body);

    const again = await ask(ALICE, '', { agentId: '1', purpose: PURPOSE });
    expect(again).toMatchObject({ status: 409, body: { error: { code: 'already_requested' } } });
    const rows = await db.sql`SELECT agent_id, wallet, purpose FROM starter_requests`;
    expect(rows).toEqual([{ agent_id: '1', wallet: ALICE, purpose: PURPOSE }]);
    const trail =
      await db.sql`SELECT actor, target FROM audit_log WHERE action = 'starter.request'`;
    expect(trail).toEqual([{ actor: ALICE, target: 'agent:1' }]);
  });

  it('saves one of two that arrive together, and takes a new one after the answer', async () => {
    const both = await Promise.all(
      [1, 2].map(() => ask(ALICE, '', { agentId: '2', purpose: PURPOSE })),
    );
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    await db.sql`
      UPDATE starter_requests SET status = 'declined', answer = 'Tell us more.',
        decided_at = now(), decided_by = ${BOB} WHERE agent_id = 2`;
    expect((await ask(ALICE, '?agent=2')).body.request).toMatchObject({
      status: 'declined',
      answer: 'Tell us more.',
    });
    expect((await ask(ALICE, '', { agentId: '2', purpose: PURPOSE })).status).toBe(200);
  });

  it('refuses strangers, visitors without a session, and wrong input', async () => {
    const good = { agentId: '1', purpose: PURPOSE };
    const answers = await Promise.all([
      ask(null, '', good),
      ask(BOB, '', good),
      ask(BOB, '?agent=1'),
      ask(ALICE, '', { ...good, agentId: '0' }),
      ask(ALICE, '', { ...good, purpose: 'Too short' }),
      ask(ALICE, '', { ...good, status: 'granted' }),
      ask(ALICE, '', good, false),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([401, 403, 403, 400, 400, 400, 503]);
  });
});
