// The settings, the connections and the rows of machines, over HTTP with a database.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countRented,
  findMachine,
  findSpec,
  placeOf,
  reportWorker,
  saveMachine,
} from '../../server/repo/machines.js';
import { hashSpec } from '../../src/domain/spec.js';
import { fakeReader } from '../services.js';
import { ALICE, BOB, CAROL, CONNECTION, startConsole } from './console.js';
import { OWNER } from './setup.js';

const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f';
const SPEC = { image: 'ubuntu:24.04', sshKey: KEY, salt: 'ab'.repeat(16) };
const newId = () => globalThis.crypto.randomUUID();

describe.skipIf(!OWNER)('machines', { timeout: 60_000, concurrent: true }, () => {
  /** @type {import('./console.js').Console} */
  let api;
  /** @type {import('../../server/db.js').Db} */
  let db;
  /** @type {import('./console.js').Console['ask']} */
  const ask = (...args) => api.ask(...args);
  /** @type {import('./console.js').Console['machine']} */
  const machine = (...args) => api.machine(...args);

  beforeAll(async () => {
    api = await startConsole();
    db = api.db;
  }, 60_000);
  beforeEach(() => {
    api.calm();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(() => api?.remove(), 60_000);

  describe('settings', () => {
    it('are saved once, and give the hash that the browser has', async () => {
      const saved = await ask(ALICE, '/compute/specs', { ...SPEC, sshKey: `${KEY} alice@laptop` });
      expect(saved).toMatchObject({ status: 200, body: { specHash: hashSpec(SPEC) } });
      expect((await ask(ALICE, '/compute/specs', SPEC)).body).toEqual(saved.body);
      expect(await findSpec(db.sql, hashSpec(SPEC))).toEqual({
        image: SPEC.image,
        sshKey: KEY,
        wallet: ALICE,
      });
      // Somebody who copies them does not take them over.
      await ask(BOB, '/compute/specs', SPEC);
      expect(await findSpec(db.sql, hashSpec(SPEC))).toMatchObject({ wallet: ALICE });
    });

    it('with a private key are refused, and the key is nowhere', async () => {
      const secret = 'MC4CAQAwBQYDK2VwBCIEINeverStoreThis';
      const sshKey = `-----BEGIN PRIVATE KEY-----\n${secret}\n-----END PRIVATE KEY-----`;
      const { status, body } = await ask(ALICE, '/compute/specs', { ...SPEC, sshKey });
      expect([status, body.error.code]).toEqual([400, 'private_key']);
      const kept = await db.sql`
        SELECT (SELECT count(*) FROM compute_specs WHERE compute_specs::text LIKE ${`%${secret}%`})
          + (SELECT count(*) FROM audit_log WHERE audit_log::text LIKE ${`%${secret}%`}) AS found`;
      expect(Number(kept[0].found)).toBe(0);
      const said = [console.warn, console.error].flatMap((log) => vi.mocked(log).mock.calls);
      expect(JSON.stringify([body, said])).not.toContain(secret);
    });

    it('need a session and correct values', async () => {
      expect((await ask(null, '/compute/specs', SPEC)).status).toBe(401);
      const wrong = [{ image: 'a;b' }, { sshKey: 'x' }, { salt: '1' }, { extra: 1 }];
      const all = await Promise.all(
        wrong.map((bad) => ask(ALICE, '/compute/specs', { ...SPEC, ...bad })),
      );
      expect(all.map(({ status }) => status)).toEqual([400, 400, 400, 400]);
    });
  });

  describe('a connection', () => {
    beforeAll(async () => {
      await machine(1n, {
        state: 'started',
        provider: 'manual',
        connection: api.crypto.seal(CONNECTION, placeOf(1n)),
      });
    });

    it('is only for the wallet that bought the order on the chain', async () => {
      const mine = await ask(ALICE, '/compute/jobs/1');
      expect(mine.body.machine).toMatchObject({ state: 'started', connection: CONNECTION });
      expect(mine.headers.get('cache-control')).toContain('no-store');
      expect((await ask(null, '/compute/jobs/1')).status).toBe(401);

      const other = await ask(BOB, '/compute/jobs/1');
      const nothing = await ask(BOB, '/compute/jobs/99');
      expect([other.status, nothing.status]).toEqual([404, 404]);
      expect(other.body.error.code).toBe(nothing.body.error.code);
      expect(other.body.error.message).toBe(nothing.body.error.message);
      // Not even for the operator
      expect((await ask(CAROL, '/compute/jobs/1')).status).toBe(404);
    });

    it('follows the chain, not the row', async () => {
      const reader = fakeReader({
        job: async (id) => /** @type {any} */ ({ id, orderId: 4n, status: 'running' }),
        order: async () => ({ buyer: BOB, gpuId: 1n }),
      });
      expect((await ask(ALICE, '/compute/jobs/1', undefined, { reader })).status).toBe(404);
    });

    it('is not shown before the start, and lies in the database as a seal', async () => {
      await machine(2n, {
        state: 'ready',
        provider: 'manual',
        connection: api.crypto.seal(CONNECTION, placeOf(2n)),
      });
      expect((await ask(ALICE, '/compute/jobs/2')).body.machine).toMatchObject({
        state: 'ready',
        connection: null,
      });
      const [row] = await db.sql`SELECT machines::text AS text FROM machines WHERE job_id = 2`;
      expect(row.text).not.toContain(CONNECTION.host);
      expect(row.text).not.toContain(Buffer.from(CONNECTION.host).toString('hex'));
    });

    it('cannot be moved to another row', async () => {
      expect(() =>
        api.crypto.open(api.crypto.seal(CONNECTION, placeOf(1n)), placeOf(2n)),
      ).toThrow();
    });
  });

  it('is stopped by its buyer only', async () => {
    await machine(3n, { state: 'started', provider: 'manual' });
    expect((await ask(BOB, '/compute/jobs/3/stop', {})).status).toBe(404);
    const first = await ask(ALICE, '/compute/jobs/3/stop', {});
    expect(first.body.stopRequestedAt).toBeGreaterThan(0);
    // Asking again does not move the end.
    expect((await ask(ALICE, '/compute/jobs/3/stop', {})).body).toEqual(first.body);
  });

  it('is never overwritten by somebody who read an older row', async () => {
    const old = await machine(5n);
    if (!old) throw new Error('No machine');
    expect(await saveMachine(db.sql, { ...old, state: 'provisioning' })).toMatchObject({
      version: old.version + 1,
    });
    expect(await saveMachine(db.sql, { ...old, state: 'failed', problem: 'x' })).toBeNull();
    expect(await findMachine(db.sql, 5n)).toMatchObject({ state: 'provisioning' });
  });

  it('are counted for each buyer and for all, but not those that were rented by hand', async () => {
    const buyer = `0x${'7e'.repeat(20)}`;
    const other = `0x${'7f'.repeat(20)}`;
    const [now, old] = [Date.now(), Date.now() - 2 * 86_400_000];
    const rented = { buyer, provider: 'runpod', provisioningAt: now };
    /** @type {[bigint, object][]} */
    const rows = [
      [101n, { ...rented, state: 'provisioning' }],
      [102n, { ...rented, state: 'failed', problem: 'x' }],
      [103n, { ...rented, state: 'cancelled' }],
      [104n, { ...rented, state: 'cancelled', provisioningAt: old }],
      [105n, { ...rented, state: 'cancelled', provider: 'manual' }],
      [106n, { ...rented, state: 'settled', startedAt: now }],
      [107n, { ...rented, state: 'failed', problem: 'x', buyer: other }],
      // Cancelled before anything was rented for it.
      [108n, { buyer, state: 'cancelled' }],
    ];
    for (const [id, changes] of rows) {
      await machine(id, changes);
      const who = 'buyer' in changes ? changes.buyer : buyer;
      // The buyer of a machine never changes, so saving does not touch it.
      await db.sql`UPDATE machines SET buyer = ${who} WHERE job_id = ${id}`;
    }
    const since = Date.now() - 86_400_000;
    const counted = await countRented(db.sql, { buyer, since });
    expect(counted).toMatchObject({ preparing: 1, failed: 2, started: 1 });
    expect(counted.failedInAll).toBeGreaterThanOrEqual(3);
    expect(await countRented(db.sql, { buyer: other, since })).toMatchObject({ failed: 1 });
  });

  // One after the other: both are about the same row.
  describe('and their worker', { concurrent: false }, () => {
    it('works alone', async () => {
      const [first, second] = [newId(), newId()];
      const report = (/** @type {string} */ holder, resting = false) =>
        reportWorker(db.sql, { name: 'compute', holder, detail: { resting } });
      expect(await report(first)).toBe(true);
      expect(await report(second)).toBe(false);
      expect(await report(first)).toBe(true);
      await db.sql`UPDATE worker_state SET seen_at = now() - interval '4 minutes'`;
      expect(await report(second, true)).toBe(true);
      // One that rests gives way at once.
      expect(await report(first)).toBe(true);
    });

    it('is only called automatic while it reports with a provider', async () => {
      const started = async () => (await ask(null, '/public/machines')).body.started;
      expect(await started()).toBe('by_hand');
      const detail = { automatic: true, signs: true };
      await db.sql`UPDATE worker_state SET detail = ${JSON.stringify(detail)}::jsonb, seen_at = now()`;
      expect(await started()).toBe('automatically');
      await db.sql`UPDATE worker_state SET seen_at = now() - interval '1 hour'`;
      expect(await started()).toBe('by_hand');
    });
  });

  it('show 30 days of prices, one for each day', async () => {
    const add = (
      /** @type {number} */ days,
      /** @type {string} */ price,
      /** @type {number} */ log,
    ) =>
      db.sql`
        INSERT INTO gpu_price_history (gpu_id, price_per_hour, changed_at, block_number, log_index)
        VALUES (1, ${price}::numeric, date_trunc('day', now()) - make_interval(days => ${days}),
          ${100 - days}, ${log})`;
    await db.sql`
      INSERT INTO gpu_models (gpu_id, name, price_per_hour, enabled, updated_at, updated_block)
      VALUES (1, 'RTX 4090', 520000, true, now(), 1)`;
    await Promise.all([
      add(40, '1', 0),
      add(3, '500000', 0),
      add(3, '510000', 1),
      add(1, '520000', 0),
    ]);
    const { days } = (await ask(null, '/public/gpus/history')).body;
    expect(days.map((/** @type {any} */ row) => row.pricePerHour)).toEqual(['510000', '520000']);
  });
});
