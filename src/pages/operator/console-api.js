// The server side of the console. The server asks on every request whether this wallet may.
import { ApiError, api } from '../../lib/http.js';
import { tellProblem } from '../../shell/wallet-panel.js';
import { toast } from '../../ui/toast.js';
import { wallet } from '../../wallet/index.js';

/**
 * @typedef {object} ConsoleMachine
 * @property {string} jobId
 * @property {string} orderId
 * @property {string} buyer
 * @property {string} gpuName
 * @property {number} minutesHeld
 * @property {number} requestedAt
 * @property {'requested' | 'provisioning' | 'ready' | 'started' | 'stopping' | 'settled' | 'failed' | 'cancelled'} state
 * @property {'manual' | 'runpod' | 'vast' | null} provider
 * @property {string | null} problem
 * @property {number | null} startedAt
 * @property {number | null} stopRequestedAt
 * @property {number | null} stoppedAt
 * @property {number | null} minutesUsed
 * @property {boolean} connected
 * @property {{ image: string, sshKey: string } | null} [spec]
 */
/**
 * @typedef {object} Overview
 * @property {{ seenAt: number, provider: string, automatic: boolean, signs: boolean, resting: boolean } | null} worker
 * @property {{ id: string, agentId: string, wallet: string, purpose: string, createdAt: string }[]} requests
 * @property {{ id: string, gpuId: string, gpuName: string, current: string, proposed: string, offer: string, provider: string, marginBps: number, createdAt: string }[]} proposals
 * @property {ConsoleMachine[]} machines
 * @property {ConsoleMachine[]} finished
 * @property {{ at: number, provider: string, differences: { jobId: string | null, text: string }[] } | null} check
 */

/** @returns {Promise<Overview>} */
export const loadOverview = () => api('/api/operator');

/** @param {string} path @param {object} [body] */
export const post = (path, body = {}) => api(`/api/operator${path}`, { method: 'POST', body });

/**
 * Runs one request behind a button, and says when it did not work.
 *
 * @param {{ update: (change: { busy: string | null }) => void }} control
 * @param {{ busy: string, work: () => Promise<unknown>, done: string, after: () => void }} options
 */
export async function press(control, { busy, work, done, after }) {
  control.update({ busy });
  try {
    await work();
    toast({ tone: 'done', text: done });
    after();
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) wallet.sessionLost();
      toast({ tone: 'bad', text: error.message });
    } else await tellProblem(error);
  } finally {
    control.update({ busy: null });
  }
}

/** Two servers read the chain, and the other one can be a block behind. */
const TRIES = 4;
const PAUSE = 2_000;

/**
 * Tells the server what was sent, for the log and for whatever waited for it. The server looks it up on
 * the chain itself.
 *
 * @param {() => void} after
 * @returns {(hash: string) => void}
 */
export const writeDown = (after) => async (hash) => {
  for (let i = 1; ; i += 1) {
    try {
      await post('/transactions', { hash });
      break;
    } catch (error) {
      const again = error instanceof ApiError && error.code === 'not_confirmed' && i < TRIES;
      if (!again) {
        console.warn('A transaction could not be written down', error);
        toast({
          tone: 'bad',
          text: `It is done on the chain, but not written down here: ${error instanceof ApiError ? error.message : 'the server did not answer.'}`,
        });
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE));
    }
  }
  after();
};
