// Moves one job at a time from "requested" to "settled". Each call looks at the chain, the database and
// the provider, does the one thing that is next, and saves it. Whatever breaks in between, the next call
// finds out where it stands and goes on. Nothing is charged before a machine answers, and nothing is
// settled before it is stopped.
import { MOST, READY_PATIENCE, START_PATIENCE } from './config.js';
import { Refusal } from './provider.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The state changes this often at most in one call. */
const MOST_STEPS = 6;
/** Something was signed, so the chain has to be asked again. */
const SIGNED = Symbol('signed');

/** @typedef {import('../../server/repo/machines.js').Machine} Machine */
/** @typedef {import('../../server/compute-chain.js').ChainJob} ChainJob */
/** @typedef {import('./provider.js').Provider} Provider */
/** @typedef {{ preparing: number, failed: number, failedInAll: number, started: number }} Rented how many machines were rented since a time, see MOST in config.js */
/**
 * @typedef {object} Parts
 * @property {{ find: (jobId: bigint) => Promise<Machine | null>, save: (machine: Machine) => Promise<Machine | null>, spec: (hash: string) => Promise<{ image: string, sshKey: string, wallet: string } | null>, rented: (buyer: string, since: number) => Promise<Rented> }} store
 * @property {(id: bigint) => Promise<ChainJob | null>} readJob
 * @property {Partial<Record<Provider['name'], Provider>>} providers
 * @property {Provider['name']} active the provider for new machines
 * @property {(connection: import('../../src/domain/connection.js').Connection) => Promise<boolean>} probe whether a machine answers
 * @property {(value: unknown, jobId: bigint) => string} seal
 * @property {import('./signer.js').Signer | null} signer null: the operator signs on /operator
 * @property {() => number} [now]
 */

/**
 * Whole minutes that are charged: from the start on the chain until the machine stopped, rounded up,
 * and never more than were held.
 *
 * @param {{ startedAt: number, stoppedAt: number, held: number }} times
 */
export const usedMinutes = ({ startedAt, stoppedAt, held }) =>
  Math.min(held, Math.max(0, Math.ceil((stoppedAt - startedAt) / MINUTE)));

/** When a running job has used up its minutes. @param {{ startedAt: number, minutesHeld: number }} job */
export const limitOf = ({ startedAt, minutesHeld }) => startedAt + minutesHeld * MINUTE;

/** @param {Parts} parts */
export function createMachines({
  store,
  readJob,
  providers,
  active,
  probe,
  seal,
  signer,
  now = Date.now,
}) {
  /** @param {Machine} machine */
  const providerOf = (machine) => providers[machine.provider ?? active] ?? null;

  /**
   * Stops the machine of a row, if there is one. True when it certainly costs nothing any more.
   *
   * @param {Machine} machine
   */
  const takeDown = async (machine) => {
    if (machine.provider === null) return true;
    const provider = providerOf(machine);
    if (!provider) return false;
    if (!provider.automatic) {
      // Without connection details the operator never had a machine for it.
      return machine.connection === null || machine.stoppedAt !== null;
    }
    // The id can be missing when we were cut off right after renting. The provider knows it.
    const id =
      machine.providerId ??
      (await provider.list()).find(({ jobId }) => jobId === machine.jobId)?.id ??
      null;
    if (id === null) return true;
    await provider.stop(id);
    const { state } = await provider.status(id);
    return state === 'gone';
  };

  /** The rules of the states. Each returns the changes, or null when there is nothing to do yet.
   * @type {Record<string, (machine: Machine, job: ChainJob) => Promise<Partial<Machine> | typeof SIGNED | null>>} */
  const steps = {
    async requested(machine) {
      const spec = await store.spec(machine.specHash);
      if (!spec) {
        return failed('The settings of this machine were not saved here, so it cannot be started.');
      }
      if (spec.wallet !== machine.buyer) {
        return failed('The settings of this machine were saved by another wallet.');
      }
      const provider = providers[active];
      if (!provider?.sells(machine.gpuName)) {
        return failed(`No ${machine.gpuName} can be rented right now.`);
      }
      if (provider.automatic) {
        const rented = await store.rented(machine.buyer, now() - DAY);
        if (rented.failed >= MOST.failed) {
          return failed(
            `${MOST.failed} machines of this wallet did not start today. Cancel this job to get the minutes back, and try it with another image tomorrow.`,
          );
        }
        if (rented.failedInAll >= MOST.failedInAll) {
          return waits(
            machine,
            'Many machines did not start today. The operator has to look at it first.',
          );
        }
        if (rented.started >= MOST.started) {
          return waits(
            machine,
            `This wallet has started ${MOST.started} machines today. This one follows tomorrow.`,
          );
        }
        if (rented.preparing >= MOST.preparing) {
          return waits(
            machine,
            'Two other machines of this wallet are being prepared. This one is next.',
          );
        }
      }
      return { state: 'provisioning', provider: active, provisioningAt: now(), problem: null };
    },

    async provisioning(machine) {
      const provider = providerOf(machine);
      if (!provider) return null;
      const late = now() - (machine.provisioningAt ?? now()) > START_PATIENCE;
      const giveUp = provider.automatic && late;
      if (machine.providerId === null && !giveUp) {
        const spec = await store.spec(machine.specHash);
        if (!spec) return failed('The settings of this machine are no longer here.');
        const { jobId, gpuName, minutesHeld } = machine;
        try {
          return { providerId: await provider.create({ jobId, gpuName, ...spec }, minutesHeld) };
        } catch (error) {
          if (error instanceof Refusal) return failed(error.message);
          throw error;
        }
      }
      if (giveUp) {
        if (!(await takeDown(machine))) return null;
        return failed(
          'The machine did not answer in time. An image needs Debian or Ubuntu inside, or an SSH server of its own.',
        );
      }
      const { state, connection } = await provider.status(
        /** @type {string} */ (machine.providerId),
      );
      if (state === 'starting') return null;
      if (state !== 'running' || !connection) {
        if (!(await takeDown(machine))) return null;
        return failed('The machine stopped before it was ready.');
      }
      if (!(await probe(connection))) return null;
      return {
        state: 'ready',
        readyAt: now(),
        problem: null,
        connection: seal(connection, machine.jobId),
      };
    },

    async ready(machine) {
      const provider = providerOf(machine);
      if (!provider) return null;
      if (provider.automatic && now() - (machine.readyAt ?? now()) > READY_PATIENCE) {
        if (!(await takeDown(machine))) return null;
        return failed('Nobody confirmed the start on the chain in time.');
      }
      // Looked at again, because a start that waited for a signature can be hours old.
      const { state, connection } = await provider.status(
        /** @type {string} */ (machine.providerId),
      );
      if (state !== 'running' || !connection || !(await probe(connection))) {
        return { state: 'provisioning', readyAt: null, provisioningAt: now() };
      }
      if (!signer) return null;
      await signer.start(machine.jobId);
      return SIGNED;
    },

    async started(machine, job) {
      const time = now();
      if (machine.stopRequestedAt !== null || time >= limitOf(job)) return { state: 'stopping' };
      const provider = providerOf(machine);
      if (!provider) return null;
      const { state } =
        machine.providerId === null ? { state: 'gone' } : await provider.status(machine.providerId);
      if (state === 'running' || state === 'starting') {
        const seen = machine.seenAt ?? job.startedAt;
        return state === 'running' && time - seen >= MINUTE ? { seenAt: time } : null;
      }
      // It ended by itself. The buyer pays until the last moment it was seen, not until now.
      return {
        state: 'stopping',
        stoppedAt: machine.stoppedAt ?? machine.seenAt ?? job.startedAt,
        problem: 'The machine ended by itself before it was stopped.',
      };
    },

    async stopping(machine, job) {
      // Also when it ended by itself: a machine that stands still can cost money too.
      if (machine.minutesUsed === null) {
        if (!(await takeDown(machine))) return null;
        const stoppedAt = machine.stoppedAt ?? now();
        // Whoever asked to stop does not pay for the time it took us, least of all when that is by hand.
        const end = Math.min(stoppedAt, machine.stopRequestedAt ?? stoppedAt);
        const used = usedMinutes({
          startedAt: job.startedAt,
          stoppedAt: end,
          held: job.minutesHeld,
        });
        return { stoppedAt, minutesUsed: used, connection: null };
      }
      if (!signer) return null;
      await signer.settle(machine.jobId, machine.minutesUsed);
      return SIGNED;
    },

    async failed(machine) {
      // A machine may have been left behind when the provider did not answer.
      if (machine.provider === null || machine.stoppedAt !== null) return null;
      return (await takeDown(machine)) ? { stoppedAt: now(), connection: null } : null;
    },
  };

  /** Says why nothing happens, once. @param {Machine} machine @param {string} problem */
  const waits = (machine, problem) => (machine.problem === problem ? null : { problem });

  /** @param {string} problem @returns {Partial<Machine>} */
  const failed = (problem) => ({ state: 'failed', problem });

  /** What the chain says always counts more than what we remember.
   * @param {Machine} machine @param {ChainJob} job @returns {Promise<Partial<Machine> | typeof SIGNED | null>} */
  const next = async (machine, job) => {
    if (job.status === 'settled' || job.status === 'cancelled') {
      if (!(await takeDown(machine))) {
        return machine.state === 'stopping' ? null : { state: 'stopping' };
      }
      const over = { state: job.status, connection: null };
      return {
        ...over,
        stoppedAt: machine.stoppedAt ?? now(),
        minutesUsed: job.status === 'settled' ? job.minutesUsed : null,
      };
    }
    if (job.status === 'running' && !['started', 'stopping'].includes(machine.state)) {
      return { state: 'started', startedAt: job.startedAt, problem: null };
    }
    return steps[machine.state](machine, job);
  };

  return {
    /**
     * Brings one job as far as it goes right now. Errors of the network come out, and the next call
     * tries the same thing again.
     *
     * @param {bigint} jobId
     * @returns {Promise<Machine | null>}
     */
    async advance(jobId) {
      let machine = await store.find(jobId);
      for (let i = 0; machine && i < MOST_STEPS; i += 1) {
        if (machine.state === 'settled' || machine.state === 'cancelled') break;
        const job = await readJob(jobId);
        if (!job) break;
        const change = await next(machine, job);
        if (change === null) break;
        if (change === SIGNED) continue;
        // When somebody else changed the row in the meantime, it is read again before the next step.
        machine = (await store.save({ ...machine, ...change })) ?? (await store.find(jobId));
      }
      return machine;
    },
  };
}
