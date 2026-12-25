// Once a day: do the provider, the database and the chain say the same?

/** @typedef {{ jobId: string | null, text: string }} Difference */

const OPEN = new Set(['requested', 'running']);
const HAS_MACHINE = new Set(['started', 'ready']);

/**
 * @param {object} found
 * @param {{ id: string, jobId: bigint }[]} found.machines what the provider runs for us
 * @param {import('../../server/repo/machines.js').Machine[]} found.rows everything unfinished in the database
 * @param {import('../../server/compute-chain.js').ChainJob[]} found.jobs all jobs of the chain
 * @param {boolean} found.automatic whether the provider can list its machines
 * @returns {Difference[]}
 */
export function compare({ machines, rows, jobs, automatic }) {
  /** @type {Difference[]} */
  const differences = [];
  const add = (/** @type {bigint} */ jobId, /** @type {string} */ text) =>
    differences.push({ jobId: String(jobId), text });

  for (const { id, jobId } of machines) {
    const job = jobs.find((item) => item.id === jobId);
    if (!job) add(jobId, `Machine ${id} runs for a job that is not on the chain.`);
    else if (!OPEN.has(job.status))
      add(jobId, `Machine ${id} still runs, but the job is ${job.status}.`);
    if (machines.some((other) => other.jobId === jobId && other.id < id)) {
      add(jobId, `Machine ${id} is a second one for the same job.`);
    }
  }
  for (const job of jobs) {
    const row = rows.find(({ jobId }) => jobId === job.id);
    if (OPEN.has(job.status) && !row)
      add(job.id, `The job is ${job.status}, but not in the database.`);
    if (row && !OPEN.has(job.status))
      add(job.id, `The job is ${job.status}, but the database says ${row.state}.`);
    if (row && job.status === 'running' && !['started', 'stopping'].includes(row.state)) {
      add(job.id, `The job runs on the chain, but the database says ${row.state}.`);
    }
    if (row && job.status === 'requested' && ['started', 'stopping'].includes(row.state)) {
      add(job.id, `The database says ${row.state}, but the job was never started on the chain.`);
    }
  }
  if (automatic) {
    for (const { jobId, state } of rows) {
      if (HAS_MACHINE.has(state) && !machines.some((machine) => machine.jobId === jobId)) {
        add(jobId, `The database says ${state}, but the provider has no machine for it.`);
      }
    }
  }
  return differences;
}
