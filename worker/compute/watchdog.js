// Stops machines at their limit, also when the database is down. It only asks the provider and the
// chain, and when the chain does not answer either, it goes by what it saw before.
import { READY_PATIENCE, START_PATIENCE } from './config.js';
import { limitOf } from './machines.js';

/**
 * @param {object} parts
 * @param {import('./provider.js').Provider} parts.provider
 * @param {(id: bigint) => Promise<import('../../server/compute-chain.js').ChainJob | null>} parts.readJob
 * @param {() => number} [parts.now]
 */
export function createWatchdog({ provider, readJob, now = Date.now }) {
  /** Until when each machine may run. @type {Map<bigint, number>} */
  const limits = new Map();

  /** @param {{ jobId: bigint, createdAt: number | null }} machine */
  const findLimit = async ({ jobId, createdAt }) => {
    try {
      const job = await readJob(jobId);
      if (!job) return null;
      if (job.status === 'running') return limitOf(job);
      if (job.status !== 'requested') return 0;
      // Not started, and long past the time in which it should have been.
      return createdAt === null ? null : createdAt + START_PATIENCE + READY_PATIENCE;
    } catch {
      // The reader has already said why. What was known before still counts.
      return limits.get(jobId) ?? null;
    }
  };

  /** Returns the jobs whose machines were stopped. @returns {Promise<bigint[]>} */
  return async function watch() {
    const stopped = [];
    const machines = await provider.list();
    for (const machine of machines) {
      const limit = await findLimit(machine);
      if (limit === null) continue;
      limits.set(machine.jobId, limit);
      if (now() < limit) continue;
      try {
        await provider.stop(machine.id);
        stopped.push(machine.jobId);
      } catch (error) {
        // One that cannot be stopped must not keep the others running. The next round tries again.
        console.warn(
          `Job ${machine.jobId} is over its limit: ${/** @type {Error} */ (error).message}`,
        );
      }
    }
    for (const jobId of limits.keys()) {
      if (!machines.some((machine) => machine.jobId === jobId)) limits.delete(jobId);
    }
    return stopped;
  };
}
