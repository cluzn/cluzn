// The settings and the connection of a machine. Everything about money is on the chain: these routes
// only hold what must not be public.
import { z } from 'zod';
import { MOST_KEY, SALT, checkImage, checkSshKey, hashSpec } from '../../src/domain/spec.js';
import { isConnection } from '../../src/domain/connection.js';
import { audit } from '../audit.js';
import { HttpError } from '../errors.js';
import { addSpec, changeMachine, findMachine, placeOf } from '../repo/machines.js';

export const jobId = z.string().regex(/^[1-9]\d{0,17}$/, 'must be the number of a job');

/** The same answer for a job that is not there and for one of somebody else. */
const noJob = () => new HttpError(404, 'job_not_found', 'There is no such machine.');

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 */
export function addComputeRoutes(route, { db, reader, deployed, crypto }) {
  /** Asks the chain, every time, who bought the order of this job. @param {string} wallet @param {string} id */
  const findOwnJob = async (wallet, id) => {
    const job = deployed ? await reader.job(BigInt(id)) : null;
    const order = job && (await reader.order(job.orderId));
    if (!job || order?.buyer !== wallet) throw noJob();
    return job;
  };

  route(
    'POST',
    '/api/compute/specs',
    {
      limit: 'write',
      session: 'required',
      body: z.strictObject({
        image: z.string().max(300),
        // A little room, so that a private key gets its own answer.
        sshKey: z.string().max(MOST_KEY * 4),
        salt: z.string().regex(SALT, 'must be 32 hex characters'),
      }),
    },
    async ({ session, body, requestId }) => {
      const { userId, wallet } = /** @type {import('../guard.js').Session} */ (session);
      const sshKey = checkSshKey(body.sshKey);
      if (!sshKey.ok) {
        throw sshKey.reason === 'private'
          ? new HttpError(
              400,
              'private_key',
              'This looks like a private key. It was not saved. Never send it to anybody, and make a new pair.',
            )
          : new HttpError(400, 'bad_key', sshKey.message);
      }
      const image = checkImage(body.image);
      if (!image.ok) throw new HttpError(400, 'bad_image', image.message);
      const spec = { image: image.value, sshKey: sshKey.value, salt: body.salt };
      const specHash = hashSpec(spec);
      await db.tx(async (sql) => {
        await addSpec(sql, { specHash, userId, ...spec });
        await audit('spec.upload', { sql, actor: wallet, target: `spec:${specHash}`, requestId });
      });
      return { specHash };
    },
  );

  route(
    'GET',
    '/api/compute/jobs/:id',
    { limit: 'read', session: 'required', params: z.strictObject({ id: jobId }) },
    async ({ session, params }) => {
      const { wallet } = /** @type {import('../guard.js').Session} */ (session);
      const job = await findOwnJob(wallet, params.id);
      const machine = await findMachine(db.sql, job.id);
      // Before the start on the chain nothing is charged, so nothing can be used either.
      const isOpen = machine?.state === 'started' && machine.connection !== null;
      const connection =
        isOpen && crypto ? crypto.open(machine.connection ?? '', placeOf(job.id)) : null;
      return {
        machine: machine && {
          state: machine.state,
          problem: machine.problem,
          stopRequestedAt: machine.stopRequestedAt,
          stoppedAt: machine.stoppedAt,
          minutesUsed: machine.minutesUsed,
          connection: isConnection(connection) ? connection : null,
        },
      };
    },
  );

  route(
    'POST',
    '/api/compute/jobs/:id/stop',
    { limit: 'write', session: 'required', params: z.strictObject({ id: jobId }) },
    async ({ session, params }) => {
      const { wallet } = /** @type {import('../guard.js').Session} */ (session);
      const job = await findOwnJob(wallet, params.id);
      if (job.status !== 'running') {
        throw new HttpError(409, 'not_running', 'This machine does not run.');
      }
      const machine = await changeMachine(db.sql, job.id, ({ stopRequestedAt }) => ({
        stopRequestedAt: stopRequestedAt ?? Date.now(),
      }));
      if (!machine) throw new HttpError(409, 'not_running', 'This machine is not known here yet.');
      return { stopRequestedAt: machine.stopRequestedAt };
    },
  );
}
