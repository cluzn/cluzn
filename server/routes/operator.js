// The operator console. Every request is checked here again: signed in, and on the list. Nothing in here
// can move money. What happens on the chain is signed by the wallet of the operator in their browser,
// and only looked up and written down here.
import { z } from 'zod';
import { isPort, isPublicHost, isUser } from '../../src/domain/connection.js';
import { audit } from '../audit.js';
import { HttpError } from '../errors.js';
import {
  changeMachine,
  findSpec,
  findWorker,
  latestCheck,
  listFinished,
  listUnfinished,
  placeOf,
} from '../repo/machines.js';
import { closeProposal, dismissProposal, listProposals } from '../repo/prices.js';
import {
  declineStarterRequest,
  findStarterRequest,
  listWaiting,
  markStarterGranted,
} from '../repo/starter.js';
import { jobId } from './compute.js';

/** @typedef {import('../guard.js').Visit} Visit */
/** @typedef {import('../guard.js').Session} Session */

/** What the operator can send, and how it is written down. @type {Record<string, { action: string, target?: (args: readonly any[]) => string }>} */
const CALLS = {
  'CluznStarter.grant': { action: 'operator.starter_grant', target: ([id]) => `agent:${id}` },
  'CluznCompute.setPrice': { action: 'operator.price_set', target: ([id]) => `gpu:${id}` },
  'CluznCompute.addGpu': { action: 'operator.gpu_add', target: ([name]) => `gpu:${name}` },
  'CluznCompute.startJob': { action: 'operator.job_start', target: ([id]) => `job:${id}` },
  'CluznCompute.settleJob': { action: 'operator.job_settle', target: ([id]) => `job:${id}` },
  'CluznCompute.sweepRevenue': { action: 'operator.sweep_revenue' },
  'CluznPool.sweepFees': { action: 'operator.sweep_fees' },
  'CluznRouter.distribute': { action: 'operator.distribute' },
  'CluznGuard.pauseAll': { action: 'operator.pause_all' },
};
const MOST_FINISHED = 10;
const uuid = z.strictObject({ id: z.uuid() });

const conflict = (/** @type {string} */ code, /** @type {string} */ text) =>
  new HttpError(409, code, text);

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 */
export function addOperatorRoutes(route, { db, reader, operators, crypto }) {
  const { sql } = db;
  const list = new Set(operators);

  /**
   * The only way a route gets into this file.
   *
   * @param {'GET' | 'POST'} method
   * @param {string} path
   * @param {Pick<import('../guard.js').Rules, 'params' | 'body'>} rules
   * @param {(visit: Visit & { wallet: string }) => unknown} handler
   */
  const operatorRoute = (method, path, rules, handler) =>
    route(
      method,
      `/api/operator${path}`,
      { ...rules, limit: method === 'GET' ? 'read' : 'write', session: 'required' },
      (visit) => {
        const { wallet } = /** @type {Session} */ (visit.session);
        if (!list.has(wallet)) {
          throw new HttpError(403, 'not_operator', 'This wallet does not run Cluzn.');
        }
        return handler({ ...visit, wallet });
      },
    );

  operatorRoute('GET', '', {}, async () => {
    const [worker, requests, proposals, machines, finished, check] = await Promise.all([
      findWorker(sql, 'compute'),
      listWaiting(sql),
      listProposals(sql),
      listUnfinished(sql),
      listFinished(sql, MOST_FINISHED),
      latestCheck(sql),
    ]);
    /** @param {import('../repo/machines.js').Machine} machine */
    const describe = (machine) => ({
      jobId: String(machine.jobId),
      orderId: String(machine.orderId),
      buyer: machine.buyer,
      gpuName: machine.gpuName,
      minutesHeld: machine.minutesHeld,
      requestedAt: machine.requestedAt,
      state: machine.state,
      provider: machine.provider,
      problem: machine.problem,
      startedAt: machine.startedAt,
      stopRequestedAt: machine.stopRequestedAt,
      stoppedAt: machine.stoppedAt,
      minutesUsed: machine.minutesUsed,
      // That there are details is enough here. Only the buyer gets to see them.
      connected: machine.connection !== null,
    });
    const byHand = machines.filter(
      ({ provider, state }) => provider === 'manual' && state === 'provisioning',
    );
    const specs = new Map(
      await Promise.all(
        byHand.map(async ({ jobId: id, specHash }) => {
          const spec = await findSpec(sql, specHash);
          return /** @type {const} */ ([id, spec && { image: spec.image, sshKey: spec.sshKey }]);
        }),
      ),
    );
    return {
      worker: worker && {
        seenAt: worker.seenAt,
        provider: worker.detail.provider,
        automatic: worker.detail.automatic === true,
        signs: worker.detail.signs === true,
        resting: worker.detail.resting === true,
      },
      requests: requests.map((row) => ({
        id: row.id,
        agentId: String(row.agent_id),
        wallet: row.wallet,
        purpose: row.purpose,
        createdAt: row.created_at,
      })),
      proposals: proposals.map((row) => ({
        id: row.id,
        gpuId: String(row.gpu_id),
        gpuName: row.gpu_name,
        current: String(row.current_price),
        proposed: String(row.proposed_price),
        offer: String(row.offer_price),
        provider: row.provider,
        marginBps: row.margin_bps,
        createdAt: row.created_at,
      })),
      machines: machines.map((machine) => ({
        ...describe(machine),
        spec: specs.get(machine.jobId) ?? null,
      })),
      finished: finished.map(describe),
      check: check && { at: check.at, provider: check.provider, differences: check.differences },
    };
  });

  // ------------------------------------------------------------------------ starter requests

  operatorRoute(
    'POST',
    '/starter-requests/:id/decline',
    { params: uuid, body: z.strictObject({ answer: z.string().trim().min(1).max(500) }) },
    async ({ params, body, wallet, requestId }) => {
      await db.tx(async (inside) => {
        const row = await declineStarterRequest(inside, { ...params, ...body, wallet });
        if (!row) throw conflict('not_waiting', 'This request already has an answer.');
        const target = `agent:${row.agent_id}`;
        const detail = { request: params.id };
        await audit('operator.starter_decline', {
          sql: inside,
          actor: wallet,
          target,
          detail,
          requestId,
        });
      });
      return { status: 'declined' };
    },
  );

  // For a line that was granted while this server could not be reached.
  operatorRoute(
    'POST',
    '/starter-requests/:id/granted',
    { params: uuid },
    async ({ params, wallet, requestId }) => {
      const request = await findStarterRequest(sql, params.id);
      if (request?.status !== 'waiting') {
        throw conflict('not_waiting', 'This request already has an answer.');
      }
      const agentId = String(request.agent_id);
      if ((await reader.starterLine(BigInt(agentId))) === 0n) {
        throw conflict('no_line', 'This agent has no starter line on the chain.');
      }
      await db.tx(async (inside) => {
        await markStarterGranted(inside, { agentId, wallet });
        const target = `agent:${agentId}`;
        await audit('operator.starter_recorded', { sql: inside, actor: wallet, target, requestId });
      });
      return { status: 'granted' };
    },
  );

  // ------------------------------------------------------------------------ what was sent

  operatorRoute(
    'POST',
    '/transactions',
    { body: z.strictObject({ hash: z.string().regex(/^0x[0-9a-f]{64}$/i) }) },
    async ({ body, wallet, requestId }) => {
      const sent = await reader.sent(body.hash);
      if (!sent) throw conflict('not_confirmed', 'This transaction is not confirmed here yet.');
      if (sent.from !== wallet) {
        throw new HttpError(403, 'not_yours', 'Another wallet sent this transaction.');
      }
      const call = CALLS[`${sent.contract}.${sent.functionName}`];
      if (!call) throw new HttpError(422, 'unknown_call', 'This is not an action of the operator.');
      const { args } = sent;
      await db.tx(async (inside) => {
        if (sent.functionName === 'grant') {
          await markStarterGranted(inside, { agentId: String(args[0]), wallet });
        }
        if (sent.functionName === 'setPrice') {
          await closeProposal(inside, { gpuId: String(args[0]), price: String(args[1]), wallet });
        }
        await audit(call.action, {
          sql: inside,
          actor: wallet,
          target: call.target?.(args) ?? null,
          requestId,
          detail: { transaction: body.hash, values: args.map(String).join(', ') },
        });
      });
      return { action: call.action };
    },
  );

  operatorRoute(
    'POST',
    '/proposals/:id/dismiss',
    { params: uuid },
    async ({ params, wallet, requestId }) => {
      await db.tx(async (inside) => {
        const row = await dismissProposal(inside, { ...params, wallet });
        if (!row) throw conflict('not_waiting', 'This proposal is no longer waiting.');
        const target = `gpu:${row.gpu_id}`;
        await audit('operator.price_dismiss', { sql: inside, actor: wallet, target, requestId });
      });
      return { status: 'dismissed' };
    },
  );

  // -------------------------------------------------------------------------------- machines

  /**
   * @param {string} path
   * @param {string} action
   * @param {(machine: import('../repo/machines.js').Machine, body: any) => Partial<import('../repo/machines.js').Machine>} change
   * @param {import('zod').ZodType} [body]
   */
  const machineRoute = (path, action, change, body) =>
    operatorRoute(
      'POST',
      `/jobs/:id/${path}`,
      { params: z.strictObject({ id: jobId }), body },
      async (visit) => {
        const { params, wallet, requestId } = visit;
        const state = await db.tx(async (inside) => {
          const machine = await changeMachine(inside, BigInt(params.id), (now) =>
            change(now, visit.body),
          );
          if (!machine) throw new HttpError(404, 'job_not_found', 'There is no such machine.');
          const target = `job:${params.id}`;
          await audit(action, { sql: inside, actor: wallet, target, requestId });
          return machine.state;
        });
        return { state };
      },
    );

  machineRoute(
    'connection',
    'operator.job_connection',
    ({ jobId: id, state, provider }, connection) => {
      if (provider !== 'manual' || !['provisioning', 'ready'].includes(state)) {
        throw conflict('wrong_state', 'This job does not wait for connection details.');
      }
      if (!crypto) {
        throw new HttpError(503, 'not_configured', 'FIELD_KEY is missing on this server.');
      }
      return {
        connection: crypto.seal(connection, placeOf(id)),
        state: 'provisioning',
        readyAt: null,
        provisioningAt: Date.now(),
      };
    },
    z.strictObject({
      host: z.string().trim().refine(isPublicHost, 'must be a public address'),
      port: z.number().refine(isPort, 'must be a port'),
      user: z.string().trim().refine(isUser, 'must be the name of a user'),
    }),
  );

  machineRoute('stop', 'operator.job_stop', ({ state, stopRequestedAt }) => {
    if (state !== 'started') throw conflict('wrong_state', 'This machine does not run.');
    return { stopRequestedAt: stopRequestedAt ?? Date.now() };
  });

  machineRoute('stopped', 'operator.job_stopped', ({ state, provider, stoppedAt }) => {
    if (provider !== 'manual' || !['started', 'stopping', 'failed'].includes(state)) {
      throw conflict(
        'wrong_state',
        'This is not a machine that was started by hand and has to stop.',
      );
    }
    return { stoppedAt: stoppedAt ?? Date.now() };
  });

  machineRoute('retry', 'operator.job_retry', ({ state, provider, stoppedAt }) => {
    if (state !== 'failed') throw conflict('wrong_state', 'Only a failed job can be tried again.');
    if (provider !== null && stoppedAt === null) {
      throw conflict('still_stopping', 'Its last machine is not stopped yet.');
    }
    return {
      state: 'requested',
      provider: null,
      providerId: null,
      connection: null,
      problem: null,
      provisioningAt: null,
      readyAt: null,
      seenAt: null,
      stoppedAt: null,
      minutesUsed: null,
    };
  });
}
