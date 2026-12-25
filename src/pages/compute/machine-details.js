// What our server knows about a machine: how far it is, and how to reach it. Only the buyer gets an
// answer, so this needs a signed-in wallet.
import { isConnection } from '../../domain/connection.js';
import { ApiError, api } from '../../lib/http.js';
import { wallet } from '../../wallet/index.js';

/** The chain is read more often than this has to be. */
const FRESH = 12_000;

/**
 * @typedef {object} Details
 * @property {string} state
 * @property {string | null} problem
 * @property {number | null} stopRequestedAt milliseconds
 * @property {import('../../domain/connection.js').Connection | null} connection
 */

/** @type {Map<string, { at: number, answer: Promise<Details | null> }>} */
const known = new Map();

/** @param {any} answer @returns {Details | null} */
function readDetails(answer) {
  const { machine } = answer ?? {};
  if (typeof machine?.state !== 'string') return null;
  return {
    state: machine.state,
    problem: typeof machine.problem === 'string' ? machine.problem : null,
    stopRequestedAt: Number.isFinite(machine.stopRequestedAt) ? machine.stopRequestedAt : null,
    connection: isConnection(machine.connection) ? machine.connection : null,
  };
}

/** @param {bigint} jobId @returns {Promise<Details | null>} */
async function ask(jobId) {
  try {
    return readDetails(await api(`/api/compute/jobs/${jobId}`));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) wallet.sessionLost();
    // The rest of the card comes from the chain and stays right without this.
    console.warn('The details of a machine could not be read', error);
    return null;
  }
}

/** Null when nobody is signed in, or nothing is known yet. @param {bigint} jobId */
export function loadDetails(jobId) {
  const { status, address } = wallet.get();
  if (status !== 'signedIn') return Promise.resolve(null);
  const key = `${address}:${jobId}`;
  const last = known.get(key);
  if (last && Date.now() - last.at < FRESH) return last.answer;
  const answer = ask(jobId);
  known.set(key, { at: Date.now(), answer });
  return answer;
}

/** The next question is asked again, for example after a sign-in. */
export const forgetDetails = () => known.clear();

/** Asks our server to stop a running machine. @param {bigint} jobId */
export async function stopMachine(jobId) {
  await api(`/api/compute/jobs/${jobId}/stop`, { method: 'POST', body: {} });
  forgetDetails();
}
