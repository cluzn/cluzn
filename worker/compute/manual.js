// The provider without an API: the operator rents the machine, and types in on /operator where it can be
// reached and when it is stopped. What they typed is read from the row of the job.
import { isConnection } from '../../src/domain/connection.js';

/**
 * @param {{ find: (jobId: bigint) => Promise<import('../../server/repo/machines.js').Machine | null>, open: (sealed: string, jobId: bigint) => unknown }} options
 * @returns {import('./provider.js').Provider}
 */
export const createManual = ({ find, open }) => ({
  name: 'manual',
  automatic: false,
  sells: () => true,
  listOffers: async () => [],
  create: async ({ jobId }) => String(jobId),
  async status(id) {
    const machine = await find(BigInt(id));
    if (!machine) return { state: 'gone' };
    if (machine.stoppedAt !== null) return { state: 'stopped' };
    if (machine.connection === null) return { state: 'starting' };
    const connection = open(machine.connection, machine.jobId);
    return isConnection(connection) ? { state: 'running', connection } : { state: 'broken' };
  },
  // Nobody can be made to press a button. The page shows it until somebody did.
  stop: async () => {},
  list: async () => [],
});
