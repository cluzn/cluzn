// Turns GET /api/public/status into the words of the page. Kept apart from the drawing, for the tests.
import { describe } from '../../lib/time.js';
import { addressOf } from '../../config/addresses.js';

/** @typedef {'Working' | 'Slow' | 'Down' | 'Not started' | 'Starting' | 'Not known' | 'Checking'} Word */
/** @typedef {{ name: string, job: string, word: Word, detail: string }} Service */

/** @type {Record<string, Word>} */
const WORDS = {
  working: 'Working',
  slow: 'Slow',
  down: 'Down',
  not_started: 'Not started',
  starting: 'Starting',
};
/** How old the newest block may be. A chain that stands still is not working, whatever its node says. */
const BLOCK_OLD = 60_000;
/** About ten minutes of blocks. */
const FAR_BEHIND = 5_000;

const JOBS = /** @type {const} */ ([
  ['API', 'Answers this site and your agents'],
  ['Database', 'Keeps sessions, chats and history'],
  ['Chain connection', 'Reads Robinhood Chain'],
  ['Indexer', 'Turns transactions into records'],
  ['Assistant', 'Answers questions in Ask'],
  ['Compute operator', 'Starts and stops machines'],
  ['Contracts', 'Hold the money'],
]);

/** @param {string | null | undefined} text @param {number} now */
const ago = (text, now) => {
  const time = Date.parse(text ?? '');
  if (Number.isNaN(time)) return null;
  // The clocks of the chain and of the visitor are never quite the same.
  const age = Math.max(0, now - time);
  const seconds = Math.round(age / 1000);
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'} ago`;
  return `${describe(age)} ago`;
};
/** @param {number} count */
const digits = (count) => count.toLocaleString('en-US');

/** @param {any} rpc @param {number} now @returns {[Word, string]} */
function chain(rpc, now) {
  const word = WORDS[rpc?.state] ?? 'Not known';
  const age = ago(rpc?.blockTime, now);
  if (word === 'Down' || !rpc?.block || !age) return [word, ''];
  const isOld = now - Date.parse(rpc.blockTime) > BLOCK_OLD;
  return [isOld ? 'Slow' : word, `Block ${digits(Number(rpc.block))}, ${age}`];
}

/** @param {any} indexer @param {number} now @returns {[Word, string]} */
function copy(indexer, now) {
  const word = WORDS[indexer?.state] ?? 'Not known';
  const age = ago(indexer?.updatedAt, now);
  if (!age || !Number.isInteger(indexer.behind)) return [word, ''];
  const isFar = word === 'Working' && indexer.behind > FAR_BEHIND;
  return [isFar ? 'Slow' : word, `${digits(indexer.behind)} blocks behind at its report ${age}`];
}

/** @param {any} ai @param {number} now @returns {[Word, string]} */
function assistant(ai, now) {
  const word = WORDS[ai?.state] ?? 'Not known';
  const age = ago(ai?.lastAnswerAt, now);
  return [word, age ? `${ai.model ?? 'Model not known'}, last answer ${age}` : ''];
}

/** @param {any} operator @param {number} now @returns {[Word, string]} */
function machines(operator, now) {
  const word = WORDS[operator?.state] ?? 'Not known';
  const age = ago(operator?.seenAt, now);
  if (!age) return [word, ''];
  return [word, `${operator.automatic ? 'Automatic' : 'By hand'}, last seen ${age}`];
}

/** @param {any} answer @returns {[Word, string]} */
function money({ deployed, contracts }) {
  if (!deployed) return ['Not started', 'Not deployed yet'];
  const list = readContracts({ contracts });
  const [silent, paused] = ['No answer', 'Paused'].map(
    (state) => list.filter(({ word }) => word === state).length,
  );
  if (contracts?.state === 'down' || list.length === 0 || silent > 0) {
    return ['Down', silent > 0 ? `${silent} of ${list.length} did not answer` : ''];
  }
  const word = WORDS[contracts.state] ?? 'Not known';
  return [word, `${list.length} deployed, ${paused === 0 ? 'none' : paused} paused`];
}

/** @param {any} answer @param {number} [now] @returns {Service[]} */
export function readServices(answer, now = Date.now()) {
  /** @type {[Word, string][]} */
  const found = [
    [WORDS[answer.api?.state] ?? 'Not known', ''],
    [WORDS[answer.database?.state] ?? 'Not known', ''],
    chain(answer.rpc, now),
    copy(answer.indexer, now),
    assistant(answer.ai, now),
    machines(answer.operator, now),
    money(answer),
  ];
  return JOBS.map(([name, job], i) => ({ name, job, word: found[i][0], detail: found[i][1] }));
}

/** Before the answer is there, and when there is none. @param {Word} api @param {Word} rest @returns {Service[]} */
export const allServices = (api, rest) =>
  JOBS.map(([name, job], i) => ({ name, job, word: i === 0 ? api : rest, detail: '' }));

/** @type {Record<string, string>} */
const CONTRACT_WORDS = {
  running: 'Running',
  paused: 'Paused',
  always_on: 'Running',
  down: 'No answer',
};

/** @param {any} answer @returns {{ name: string, address: string, word: string, note: string }[]} */
export const readContracts = ({ contracts }) =>
  // The state comes from the answer, the address only from our own list.
  (Array.isArray(contracts?.list) ? contracts.list : []).flatMap((/** @type {any} */ item) => {
    const word = CONTRACT_WORDS[item?.state];
    const address = addressOf(item?.name);
    if (!word || !address) return [];
    const note = item.state === 'always_on' ? 'Cannot be paused' : '';
    return [{ name: String(item.name), address, word, note }];
  });
