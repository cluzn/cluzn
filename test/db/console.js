// The API with a database of its own and three signed-in wallets. Jobs 1 to 9 belong to Alice, and Carol
// is the operator.
import { randomBytes } from 'node:crypto';
import { migrate } from '../../db/migrate.js';
import { newToken, sha256 } from '../../server/auth/cookie.js';
import { createApp } from '../../server/create-app.js';
import { createDb } from '../../server/db.js';
import { createFieldCrypto } from '../../server/field-crypto.js';
import { addSession } from '../../server/repo/auth.js';
import { addMachine, changeMachine } from '../../server/repo/machines.js';
import { fakeReader, fakeServices } from '../services.js';
import { createTestDatabase } from './setup.js';

const ORIGIN = 'http://localhost:5173';
export const ALICE = `0x${'a1'.repeat(20)}`;
export const BOB = `0x${'b0'.repeat(20)}`;
export const CAROL = `0x${'c0'.repeat(20)}`;
export const CONNECTION = Object.freeze({ host: '203.0.113.7', port: 22022, user: 'root' });

export async function startConsole() {
  const place = await createTestDatabase();
  await migrate(place.ownerUrl);
  const db = createDb(await place.appUrl());
  /** @type {Record<string, string>} */
  const cookies = {};
  await Promise.all(
    [ALICE, BOB, CAROL].map(async (wallet) => {
      const token = newToken();
      const session = { wallet, tokenHash: sha256(token), userAgentHash: null, seconds: 600 };
      await addSession(db.sql, session);
      cookies[wallet] = `cluzn-local=${token}`;
    }),
  );
  const crypto = createFieldCrypto(randomBytes(32).toString('hex'));
  /** @type {any} */
  const reader = fakeReader();
  let visits = 0;
  return {
    db,
    crypto,
    reader,
    remove: place.remove,

    /** What the chain says before every test. */
    calm() {
      reader.job.mockImplementation(async (/** @type {bigint} */ id) =>
        id < 10n ? { id, orderId: 4n, status: 'running' } : null,
      );
      reader.order.mockImplementation(async () => ({ buyer: ALICE, gpuId: 1n }));
      reader.starterLine.mockResolvedValue(0n);
      reader.sent.mockResolvedValue(null);
    },

    /** @param {string | null} wallet @param {string} path @param {unknown} [body] @param {object} [services] @param {{ method?: string, key?: string }} [how] */
    async ask(wallet, path, body, services = {}, { method, key } = {}) {
      const { handle } = createApp({
        services: fakeServices({
          db,
          reader,
          deployed: true,
          operators: [CAROL],
          crypto,
          ...services,
        }),
        origins: [ORIGIN],
        ipSecret: 'secret',
        secure: false,
      });
      visits += 1;
      const response = await handle(
        new Request(`${ORIGIN}/api${path}`, {
          method: method ?? (body === undefined ? 'GET' : 'POST'),
          headers: {
            origin: ORIGIN,
            'content-type': 'application/json',
            cookie: wallet ? cookies[wallet] : '',
            ...(key && { authorization: `Bearer ${key}` }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
        { ip: `198.51.100.${visits % 250}` },
      );
      return { status: response.status, body: await response.json(), headers: response.headers };
    },

    /** A job that the worker knows. @param {bigint} jobId @param {Partial<import('../../server/repo/machines.js').Machine>} [changes] */
    async machine(jobId, changes = {}) {
      await addMachine(db.sql, {
        jobId,
        orderId: 4n,
        buyer: ALICE,
        gpuName: 'RTX 4090',
        specHash: `0x${'0d'.repeat(32)}`,
        minutesHeld: 60,
        requestedAt: Date.now(),
      });
      return changeMachine(db.sql, jobId, () => changes);
    },
  };
}
/** @typedef {Awaited<ReturnType<typeof startConsole>>} Console */
