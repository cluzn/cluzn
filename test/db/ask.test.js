import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate.js';
import { newToken, sha256 } from '../../server/auth/cookie.js';
import { createApp } from '../../server/create-app.js';
import { createDb } from '../../server/db.js';
import { addSession } from '../../server/repo/auth.js';
import { says, startFake } from '../ollama/fake.js';
import { fakeServices } from '../services.js';
import { OWNER, createTestDatabase } from './setup.js';

const ORIGIN = 'http://localhost:5173';
const ALICE = `0x${'a1'.repeat(20)}`;
const BOB = `0x${'b0'.repeat(20)}`;
const QUESTION = `What is a line? '); DROP TABLE users; --`;

describe.skipIf(!OWNER)('saved conversations', { timeout: 30_000 }, () => {
  /** @type {Awaited<ReturnType<typeof createTestDatabase>>} */
  let place;
  /** @type {import('../../server/db.js').Db} */
  let db;
  /** @type {Awaited<ReturnType<typeof startFake>>} */
  let fake;
  /** @type {ReturnType<typeof createApp>['handle']} */
  let handle;
  /** @type {Record<string, string>} */
  const cookies = {};

  beforeAll(async () => {
    place = await createTestDatabase();
    await migrate(place.ownerUrl);
    db = createDb(await place.appUrl());
    fake = await startFake([says('A line is a limit.')]);
    await fake.door.warmUp({ messages: [], tools: [] }, new AbortController().signal);
    ({ handle } = createApp({
      services: fakeServices({ db, gateway: fake.gateway, deployed: true }),
      origins: [ORIGIN],
      ipSecret: 'secret',
      secure: false,
    }));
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
    fake?.stop();
    await place?.remove();
  }, 60_000);

  /** @param {string | null} wallet @param {string} method @param {string} path @param {object} [body] @param {string} [ip] */
  const send = (wallet, method, path, body, ip = '203.0.113.9') =>
    handle(
      new Request(`${ORIGIN}/api/ai${path}`, {
        method,
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          cookie: wallet ? cookies[wallet] : '',
        },
        body: body && JSON.stringify(body),
      }),
      { ip },
    );
  /** The last event of an answer. @param {Response} response */
  const last = async (response) =>
    JSON.parse(/** @type {string} */ ((await response.text()).trim().split('data: ').at(-1)));

  it('are saved, continued, read and deleted only by their owner', async () => {
    const first = await last(await send(ALICE, 'POST', '/ask', { question: QUESTION }));
    expect(first).toMatchObject({ saved: true, answer: { text: 'A line is a limit.' } });
    const { threadId } = first;
    const second = await last(
      await send(ALICE, 'POST', '/ask', { question: 'And then?', threadId }),
    );
    expect(second.threadId).toBe(threadId);
    // The model got to read what was said before.
    const said = fake.seen.at(-1).messages.map((/** @type {any} */ { content }) => content);
    expect(said.slice(1, 4)).toEqual([
      QUESTION,
      'A line is a limit.',
      expect.stringMatching(/^And/),
    ]);

    const { threads } = await (await send(ALICE, 'GET', '/threads')).json();
    expect(threads).toEqual([expect.objectContaining({ id: threadId, title: QUESTION })]);
    const { messages } = await (await send(ALICE, 'GET', `/threads/${threadId}`)).json();
    expect(messages.map((/** @type {any} */ { role }) => role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(messages[1].detail).toEqual({ kind: 'checked', links: [], steps: [] });

    expect((await (await send(BOB, 'GET', '/threads')).json()).threads).toEqual([]);
    expect((await send(BOB, 'GET', `/threads/${threadId}`)).status).toBe(404);
    expect((await send(BOB, 'DELETE', `/threads/${threadId}`)).status).toBe(404);
    expect((await send(BOB, 'POST', '/ask', { question: 'Hi', threadId })).status).toBe(404);
    expect((await send(null, 'GET', '/threads')).status).toBe(401);

    expect((await send(ALICE, 'DELETE', `/threads/${threadId}`)).status).toBe(200);
    expect((await send(ALICE, 'GET', `/threads/${threadId}`)).status).toBe(404);
    expect(await db.sql`SELECT 1 FROM ai_messages WHERE thread_id = ${threadId}::uuid`).toEqual([]);
  });

  it('of visitors are not saved, and they get five questions a day', async () => {
    const ip = '198.51.100.7';
    for (let i = 0; i < 5; i += 1) {
      const answer = await last(await send(null, 'POST', '/ask', { question: 'Hi' }, ip));
      expect(answer).toMatchObject({ saved: false, threadId: null });
    }
    const response = await send(null, 'POST', '/ask', { question: 'Hi' }, ip);
    expect(response.status).toBe(429);
    expect((await response.json()).error.message).toContain('all 5 questions for today');
    // Somebody who signs in behind the same connection has questions of their own.
    const [{ count }] = await db.sql`SELECT count(*)::int AS count FROM ai_threads`;
    expect(count).toBe(0);
  });
});
