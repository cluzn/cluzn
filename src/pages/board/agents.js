// Reads GET /api/public/agents. What does not look like an agent is left out instead of shown half.
import { api } from '../../lib/http.js';

const WHOLE = /^\d{1,78}$/;
const ID = /^[1-9]\d{0,17}$/;

export const SORTS = /** @type {const} */ ([
  'score',
  'repaid',
  'volume',
  'streak',
  'debt',
  'latest',
  'newest',
]);
export const FILTERS = /** @type {const} */ (['all', 'active', 'clean', 'line']);

/** @typedef {typeof SORTS[number]} SortKey */
/** @typedef {{ page: number, sort: SortKey, order: 'desc' | 'asc', show: typeof FILTERS[number], search: string }} Query */
/**
 * @typedef {object} BoardAgent
 * @property {string} id
 * @property {string} name written by a stranger
 * @property {number | null} rank null without a score
 * @property {number} score
 * @property {number} repaid
 * @property {bigint} volume
 * @property {number} streak
 * @property {number} defaults
 * @property {bigint} debt
 * @property {number | null} lastRepaidAt
 */

/** @type {Readonly<Query>} */
export const START = Object.freeze({
  page: 1,
  sort: 'score',
  order: 'desc',
  show: 'all',
  search: '',
});

/** What the address asks for. Anything unknown becomes the start value. @param {string} text @returns {Query} */
export function readQuery(text) {
  const given = new URLSearchParams(text);
  const page = given.get('page') ?? '';
  return {
    page: /^[1-9]\d{0,3}$/.test(page) ? Number(page) : START.page,
    sort: SORTS.find((key) => key === given.get('sort')) ?? START.sort,
    order: given.get('order') === 'asc' ? 'asc' : START.order,
    show: FILTERS.find((key) => key === given.get('show')) ?? START.show,
    search: (given.get('search') ?? '').trim().slice(0, 80),
  };
}

/** Only what differs from the start, so that addresses stay short. @param {Query} query */
export function writeQuery(query) {
  const entries = Object.entries(query)
    .filter(([key, value]) => value !== START[/** @type {keyof Query} */ (key)])
    .map(([key, value]) => [key, String(value)]);
  return entries.length > 0 ? `?${new URLSearchParams(entries)}` : '';
}

/** @param {any} item @returns {BoardAgent[]} */
function readAgent(item) {
  const { id, name, score, record, openDebt, lastRepaidAt } = item ?? {};
  const isComplete =
    ID.test(id ?? '') &&
    typeof name === 'string' &&
    Number.isInteger(score) &&
    [record?.repaid, record?.streak, record?.defaults].every(Number.isInteger) &&
    WHOLE.test(record?.volume ?? '') &&
    WHOLE.test(openDebt ?? '');
  if (!isComplete) return [];
  const { repaid, streak, defaults, volume } = record;
  return [
    {
      id,
      name,
      rank: Number.isInteger(item.rank) ? item.rank : null,
      score,
      repaid,
      streak,
      defaults,
      volume: BigInt(volume),
      debt: BigInt(openDebt),
      lastRepaidAt: lastRepaidAt ? Date.parse(lastRepaidAt) : null,
    },
  ];
}

/** @param {any} answer */
export const readAgents = (answer) => ({
  deployed: answer?.deployed !== false,
  agents: (Array.isArray(answer?.agents) ? answer.agents : []).flatMap(readAgent),
  total: Number.isInteger(answer?.total) ? /** @type {number} */ (answer.total) : 0,
  pageSize: Number.isInteger(answer?.pageSize) ? /** @type {number} */ (answer.pageSize) : 25,
});

/** @param {Query} query @param {AbortSignal} signal */
export const loadAgents = async (query, signal) =>
  readAgents(await api(`/api/public/agents${writeQuery(query)}`, { signal }));
