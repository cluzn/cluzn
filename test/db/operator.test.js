// The console of the operator, over HTTP with a database.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addCheck, changeMachine, findMachine, placeOf } from '../../server/repo/machines.js';
import { propose } from '../../server/repo/prices.js';
import { addStarterRequest } from '../../server/repo/starter.js';
import { fakeReader } from '../services.js';
import { ALICE, BOB, CAROL, CONNECTION, startConsole } from './console.js';
import { OWNER } from './setup.js';

const newId = () => globalThis.crypto.randomUUID();

describe.skipIf(!OWNER)('the operator', { timeout: 60_000, concurrent: true }, () => {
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

  const hash = `0x${'ab'.repeat(32)}`;
  const trail = async (/** @type {string} */ action) =>
    db.sql`SELECT actor, target, detail FROM audit_log WHERE action = ${action} ORDER BY id DESC`;

  /** @param {string} agentId @returns {Promise<any[]>} */
  const waiting = async (agentId) =>
    (await ask(CAROL, '/operator')).body.requests.filter(
      (/** @type {any} */ request) => request.agentId === agentId,
    );

  it('is asked for on every route', async () => {
    const id = newId();
    /** @type {[string, unknown?][]} */
    const routes = [
      ['/operator'],
      [`/operator/starter-requests/${id}/decline`, { answer: 'No' }],
      [`/operator/starter-requests/${id}/granted`, {}],
      ['/operator/transactions', { hash }],
      [`/operator/proposals/${id}/dismiss`, {}],
      ['/operator/jobs/1/connection', CONNECTION],
      ['/operator/jobs/1/stop', {}],
      ['/operator/jobs/1/stopped', {}],
      ['/operator/jobs/1/retry', {}],
    ];
    await Promise.all(
      routes.map(async ([path, body]) => {
        const [nobody, alice] = await Promise.all([ask(null, path, body), ask(ALICE, path, body)]);
        expect(nobody.status, path).toBe(401);
        expect(alice, path).toMatchObject({
          status: 403,
          body: { error: { code: 'not_operator' } },
        });
      }),
    );
  });

  it('declines a request with a reason, once', async () => {
    await addStarterRequest(db.sql, {
      agentId: '1',
      wallet: ALICE,
      purpose: 'Buys weather data and sells forecasts.',
    });
    const requests = await waiting('1');
    expect(requests).toMatchObject([
      { agentId: '1', wallet: ALICE, purpose: 'Buys weather data and sells forecasts.' },
    ]);
    const path = `/operator/starter-requests/${requests[0].id}/decline`;
    expect((await ask(CAROL, path, { answer: ' ' })).status).toBe(400);
    expect((await ask(CAROL, path, { answer: 'Tell us more.' })).status).toBe(200);
    expect((await ask(CAROL, path, { answer: 'Again' })).status).toBe(409);
    const [row] = await db.sql`
      SELECT status, answer, decided_by FROM starter_requests WHERE agent_id = 1`;
    expect(row).toEqual({ status: 'declined', answer: 'Tell us more.', decided_by: CAROL });
    expect((await trail('operator.starter_decline'))[0]).toMatchObject({
      actor: CAROL,
      target: 'agent:1',
    });
  });

  it('approves with a grant that is on the chain', async () => {
    await addStarterRequest(db.sql, {
      agentId: '2',
      wallet: ALICE,
      purpose: 'Sells forecasts of the weather to others.',
    });
    const reader = fakeReader();
    const send = () => ask(CAROL, '/operator/transactions', { hash }, { reader });
    expect((await send()).body.error.code).toBe('not_confirmed');
    const grant = {
      from: CAROL,
      contract: 'CluznStarter',
      functionName: 'grant',
      args: [2n, 5_000_000n],
    };
    reader.sent.mockResolvedValue({ ...grant, from: BOB });
    expect((await send()).status).toBe(403);
    reader.sent.mockResolvedValue({ ...grant, functionName: 'grantRole' });
    expect((await send()).status).toBe(422);
    reader.sent.mockResolvedValue(grant);
    expect((await send()).body).toEqual({ action: 'operator.starter_grant' });
    const rows = await db.sql`SELECT status FROM starter_requests WHERE agent_id = 2`;
    expect(rows).toEqual([{ status: 'granted' }]);
    expect((await trail('operator.starter_grant'))[0]).toEqual({
      actor: CAROL,
      target: 'agent:2',
      detail: { transaction: hash, values: '2, 5000000' },
    });
  });

  it('can write down a line that was granted while the server was away', async () => {
    await addStarterRequest(db.sql, {
      agentId: '3',
      wallet: ALICE,
      purpose: 'Reads maps and answers questions on them.',
    });
    const [{ id }] = await waiting('3');
    const path = `/operator/starter-requests/${id}/granted`;
    const reader = fakeReader();
    expect((await ask(CAROL, path, {}, { reader })).body.error.code).toBe('no_line');
    reader.starterLine.mockResolvedValue(8n);
    expect((await ask(CAROL, path, {}, { reader })).body).toEqual({ status: 'granted' });
  });

  it('sees one proposal for each model, and answers it', async () => {
    const proposal = {
      gpuId: 1n,
      gpuName: 'RTX 4090',
      current: 500_000n,
      proposed: 480_000n,
      offer: 400_000n,
      provider: 'runpod',
      marginBps: 2_000,
    };
    for (const proposed of [480_000n, 470_000n]) {
      await db.tx((sql) => propose(sql, { ...proposal, proposed }));
    }
    const { proposals } = (await ask(CAROL, '/operator')).body;
    expect(proposals).toMatchObject([{ gpuId: '1', proposed: '470000', current: '500000' }]);
    const path = `/operator/proposals/${proposals[0].id}/dismiss`;
    expect((await ask(CAROL, path, {})).status).toBe(200);
    expect((await ask(CAROL, path, {})).status).toBe(409);

    await db.tx((sql) => propose(sql, proposal));
    const reader = fakeReader();
    reader.sent.mockResolvedValue({
      from: CAROL,
      contract: 'CluznCompute',
      functionName: 'setPrice',
      args: [1n, 480_000n, true],
    });
    expect((await ask(CAROL, '/operator/transactions', { hash }, { reader })).status).toBe(200);
    const rows = await db.sql`SELECT status FROM price_proposals ORDER BY created_at`;
    expect(rows.map(({ status }) => status)).toEqual(['replaced', 'dismissed', 'sent']);
  });

  it('types in a connection, and says when a machine is stopped', async () => {
    await machine(6n, { state: 'provisioning', provider: 'manual', provisioningAt: 1 });
    const send = (/** @type {object} */ body, services = {}) =>
      ask(CAROL, '/operator/jobs/6/connection', body, services);
    for (const bad of [{ host: '10.0.0.1' }, { port: 0 }, { user: '-x' }]) {
      expect((await send({ ...CONNECTION, ...bad })).status).toBe(400);
    }
    expect((await send(CONNECTION, { crypto: null })).body.error.message).toContain('FIELD_KEY');
    expect((await send(CONNECTION)).status).toBe(200);
    const row = await findMachine(db.sql, 6n);
    expect(api.crypto.open(row?.connection ?? '', placeOf(6n))).toEqual(CONNECTION);

    expect((await ask(CAROL, '/operator/jobs/6/stopped', {})).status).toBe(409);
    await changeMachine(db.sql, 6n, () => ({ state: 'stopping' }));
    expect((await ask(CAROL, '/operator/jobs/6/stopped', {})).status).toBe(200);
    expect((await findMachine(db.sql, 6n))?.stoppedAt).toBeGreaterThan(0);
    expect((await trail('operator.job_stopped'))[0]).toMatchObject({ target: 'job:6' });
  });

  it('tries a failed job again, once its last machine is stopped', async () => {
    const failed = /** @type {const} */ ({
      state: 'failed',
      provider: 'runpod',
      problem: 'No answer.',
    });
    await machine(7n, failed);
    const retry = () => ask(CAROL, '/operator/jobs/7/retry', {});
    expect((await retry()).body.error.code).toBe('still_stopping');
    await changeMachine(db.sql, 7n, () => ({ stoppedAt: Date.now() }));
    expect((await retry()).body).toEqual({ state: 'requested' });
    expect((await retry()).status).toBe(409);
    expect(await findMachine(db.sql, 7n)).toMatchObject({ provider: null, problem: null });
  });

  it('sees machines and the daily check, and no connection', async () => {
    await addCheck(db.sql, { provider: 'runpod', differences: [{ jobId: '1', text: 'Odd.' }] });
    await machine(1n, {
      state: 'started',
      provider: 'manual',
      connection: api.crypto.seal(CONNECTION, placeOf(1n)),
    });
    const { body } = await ask(CAROL, '/operator');
    expect(body.check).toMatchObject({ differences: [{ jobId: '1', text: 'Odd.' }] });
    const one = body.machines.find((/** @type {any} */ item) => item.jobId === '1');
    expect(one).toMatchObject({ connected: true });
    expect(JSON.stringify(body)).not.toMatch(/"connection"|203\.0\.113\.7/);
  });
});
