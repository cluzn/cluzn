// What a model cost in the last 30 days, from our own records.
import { api } from '../../lib/http.js';
import { formatDay } from '../../lib/time.js';

const AMOUNT = /^\d{1,30}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;

/** @typedef {{ label: string, value: bigint }} PricePoint */
/** @typedef {Map<bigint, PricePoint[]>} PriceHistory by the number of the model */

/** Reads GET /api/public/gpus/history. What is incomplete is left out. @param {any} answer @returns {PriceHistory} */
export function readHistory(answer) {
  /** @type {PriceHistory} */
  const history = new Map();
  for (const { id, day, pricePerHour } of Array.isArray(answer?.days) ? answer.days : []) {
    if (!AMOUNT.test(id ?? '') || !DAY.test(day ?? '') || !AMOUNT.test(pricePerHour ?? ''))
      continue;
    const points = history.get(BigInt(id)) ?? [];
    points.push({ label: formatDay(Date.parse(`${day}T12:00`)), value: BigInt(pricePerHour) });
    history.set(BigInt(id), points);
  }
  return history;
}

/** Empty when it cannot be read: the prices themselves come from the chain and do not need it. */
export async function loadHistory() {
  try {
    return readHistory(await api('/api/public/gpus/history'));
  } catch (error) {
    console.warn('The price history could not be read', error);
    return new Map();
  }
}
