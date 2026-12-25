// Reads what the API says about one agent. A loan or an event that is not complete is left out.
import { api } from '../../lib/http.js';

const WHOLE = /^\d{1,78}$/;
const HASH = /^0x[0-9a-f]{64}$/i;
const ACCOUNT = /^0x[0-9a-f]{40}$/i;
const OUTCOMES = /** @type {const} */ (['on_time', 'late', 'defaulted']);
const STATES = /** @type {const} */ (['open', 'drawn', 'defaulted', 'closed']);

/** @typedef {{ amount: bigint, outcome: typeof OUTCOMES[number], counted: boolean | null, txHash: string, lineId: string, time: number }} Loan */
/** @typedef {{ id: string, kind: string | null, state: typeof STATES[number], limit: bigint, owed: bigint, dueAt: number | null }} AgentLine */
/** @typedef {{ kind: string, txHash: string, time: number, lineId: string | null, amount: bigint | null, address: string | null, name: string | null, active: boolean | null }} Happening */
/**
 * @typedef {object} AgentRecord
 * @property {string} id
 * @property {string} name written by a stranger
 * @property {string} owner
 * @property {string} wallet
 * @property {boolean} active
 * @property {boolean} blocked
 * @property {boolean} hasProfile
 * @property {number} createdAt
 * @property {number} score as we wrote it down
 * @property {number | null} chainScore as the contract says. Null when it did not answer.
 * @property {import('../../domain/score.js').ScoreRecord} record
 * @property {bigint} debt
 * @property {Loan[]} loans that ended, newest first
 * @property {number} loanCount all of them
 * @property {AgentLine[]} lines
 * @property {boolean} moreLines
 */

/** @param {any} text */
const amount = (text) => (WHOLE.test(text ?? '') ? BigInt(text) : null);
/** @param {any} list @returns {any[]} */
const many = (list) => (Array.isArray(list) ? list : []);

/** @param {any} item @returns {Loan[]} */
function readLoan(item) {
  const value = amount(item?.amount);
  const outcome = OUTCOMES.find((word) => word === item?.outcome);
  const time = Date.parse(item?.time);
  if (value === null || !outcome || !HASH.test(item.txHash ?? '') || Number.isNaN(time)) return [];
  const counted = typeof item.counted === 'boolean' ? item.counted : null;
  return [{ amount: value, outcome, counted, txHash: item.txHash, lineId: item.lineId, time }];
}

/** @param {any} item @returns {AgentLine[]} */
function readLine(item) {
  const [limit, principal, fee] = [item?.limit, item?.principal, item?.fee].map(amount);
  const state = STATES.find((word) => word === item?.status);
  if (limit === null || principal === null || fee === null || !state) return [];
  return [
    {
      id: String(item.id),
      kind: item.kind ?? null,
      state,
      limit,
      owed: principal + fee,
      dueAt: item.dueAt ? Date.parse(item.dueAt) : null,
    },
  ];
}

/** Null when the answer does not hold an agent. @param {any} answer @returns {AgentRecord | null} */
export function readRecord(answer) {
  const { agent } = answer ?? {};
  const { repaid, late, defaults, streak } = agent?.record ?? {};
  const volume = amount(agent?.record?.volume);
  const debt = amount(agent?.openDebt);
  const isComplete =
    typeof agent?.name === 'string' &&
    [agent.score, repaid, late, defaults, streak].every(Number.isInteger) &&
    [agent.owner, agent.wallet].every((value) => ACCOUNT.test(value ?? ''));
  if (!isComplete || volume === null || debt === null) return null;
  const loans = many(answer.loans).flatMap(readLoan);
  return {
    id: String(agent.id),
    name: agent.name,
    owner: agent.owner,
    wallet: agent.wallet,
    active: agent.active === true,
    blocked: agent.blocked === true,
    hasProfile: Boolean(agent.metadataUri),
    createdAt: Date.parse(agent.createdAt),
    score: agent.score,
    chainScore: Number.isInteger(agent.chainScore) ? agent.chainScore : null,
    record: { repaid, late, defaults, streak, volume },
    debt,
    loans,
    loanCount: Number.isInteger(answer.loanCount) ? answer.loanCount : loans.length,
    lines: many(answer.lines).flatMap(readLine),
    moreLines: answer.more?.lines === true,
  };
}

/** @param {any} item @returns {Happening[]} */
function readHappening(item) {
  const time = Date.parse(item?.time);
  if (typeof item?.kind !== 'string' || !HASH.test(item.txHash ?? '') || Number.isNaN(time)) {
    return [];
  }
  return [
    {
      kind: item.kind,
      txHash: item.txHash,
      time,
      lineId: item.lineId ?? null,
      amount: amount(item.amount),
      address: ACCOUNT.test(item.address ?? '') ? item.address : null,
      name: typeof item.name === 'string' ? item.name : null,
      active: typeof item.active === 'boolean' ? item.active : null,
    },
  ];
}

/** @param {any} answer @returns {{ events: Happening[], next: string | null }} */
export const readHappenings = (answer) => ({
  events: many(answer?.events).flatMap(readHappening),
  next: typeof answer?.next === 'string' ? answer.next : null,
});

/** @param {bigint} id */
export const loadRecord = async (id) => readRecord(await api(`/api/public/agents/${id}`));

/** @param {string} id @param {string | null} before where the last part ended */
export const loadHappenings = async (id, before) =>
  readHappenings(
    await api(
      `/api/public/agents/${id}/history${before ? `?${new URLSearchParams({ before })}` : ''}`,
    ),
  );

/** @param {string} id @returns {Promise<{ state: string, description?: string | null, website?: string | null } | null>} */
export const loadProfile = async (id) =>
  (await api(`/api/public/agents/${id}/profile`))?.profile ?? null;
