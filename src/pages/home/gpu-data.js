import { DEFAULT_GPU_TERMS, PRICE_MAX_AGE, quoteMinutes } from '../../domain/compute.js';

export const ROWS = 24;
export const HOURS = [10, 50, 200];
const DIGITS = /^\d{1,30}$/;

/** @typedef {{ days: number, premiumBps: number }} GpuTerm */
/** @typedef {{ name: string, price: bigint, updatedAt: number }} Gpu updatedAt in milliseconds */

/**
 * Reads GET /api/public/gpus: `{ gpus: [{ name, pricePerHour, updatedAt, enabled }], terms: [{ days,
 * premiumBps }] }`. Prices are strings of base units, times are ISO text. What is incomplete is left out.
 *
 * @param {any} answer
 * @returns {{ gpus: Gpu[], terms: readonly GpuTerm[] }}
 */
export function readGpus(answer) {
  const list = Array.isArray(answer?.gpus) ? answer.gpus : [];
  const gpus = list.flatMap((/** @type {any} */ gpu) => {
    const updatedAt = Date.parse(gpu?.updatedAt);
    const complete =
      gpu?.enabled === true &&
      typeof gpu.name === 'string' &&
      gpu.name !== '' &&
      DIGITS.test(gpu.pricePerHour ?? '') &&
      BigInt(gpu.pricePerHour) > 0n &&
      Number.isFinite(updatedAt);
    return complete ? [{ name: gpu.name, price: BigInt(gpu.pricePerHour), updatedAt }] : [];
  });
  const terms = Array.isArray(answer?.terms)
    ? answer.terms.filter(
        (/** @type {any} */ term) =>
          Number.isInteger(term?.days) &&
          term.days > 0 &&
          Number.isInteger(term.premiumBps) &&
          term.premiumBps >= 0,
      )
    : [];
  return { gpus, terms: terms.length > 0 ? terms : DEFAULT_GPU_TERMS };
}

/** How many dots high a price stands. The dearest one takes all rows. @param {bigint} price @param {bigint} dearest */
export const rowsFor = (price, dearest) =>
  Math.max(1, Number((price * BigInt(ROWS) * 2n + dearest) / (dearest * 2n)));

/** What each number of hours costs for each term. @param {bigint} price @param {readonly GpuTerm[]} terms */
export const priceTable = (price, terms) =>
  terms.map(({ days, premiumBps }) => ({
    days,
    costs: HOURS.map((hours) => quoteMinutes(price, hours * 60, premiumBps)),
  }));

/** @param {number} updatedAt @param {number} now */
export const isTooOld = (updatedAt, now) => now - updatedAt > PRICE_MAX_AGE;
