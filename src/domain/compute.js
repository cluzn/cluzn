// What prepaid GPU time costs, exactly as CluznCompute.quote counts it.
import { ceilDiv } from './loan.js';

/** The terms the contract starts with: how long the minutes stay valid, and what that costs extra. */
export const DEFAULT_GPU_TERMS = Object.freeze([
  Object.freeze({ days: 30, premiumBps: 0 }),
  Object.freeze({ days: 90, premiumBps: 300 }),
  Object.freeze({ days: 180, premiumBps: 600 }),
]);

/** After this many milliseconds without an update the contract refuses to sell at a price. */
export const PRICE_MAX_AGE = 86_400_000;

/** What setPrice accepts: a step of at most 25%, and one change in an hour (in milliseconds). */
export const MAX_STEP_BPS = 2_500;
export const PRICE_COOLDOWN = 3_600_000;

/** The lowest and the highest price that setPrice takes after this one. @param {bigint} current */
export function priceRange(current) {
  const step = (current * BigInt(MAX_STEP_BPS)) / 10_000n;
  return { least: current - step, most: current + step };
}

/** The most a buyer pays: the total they saw, and at most 1% more if the price changes on the way.
 * @param {bigint} cost */
export const mostFor = (cost) => cost + cost / 100n;

/** The operator has a day after the end of a job to settle it. Then the buyer takes the minutes back. */
export const SETTLE_WINDOW = 86_400;

/**
 * What a refund pays, as CluznCompute.refund counts it.
 *
 * @param {{ paid: bigint, released: bigint }} order
 * @param {number} feeBps
 */
export function refundOf({ paid, released }, feeBps) {
  const left = paid - released;
  const fee = (left * BigInt(feeBps)) / 10_000n;
  return { back: left - fee, fee };
}

/**
 * Where a running job stands. Times are seconds.
 *
 * @param {{ startedAt: number, minutesHeld: number }} job
 * @param {number} now
 */
export function runningTime({ startedAt, minutesHeld }, now) {
  const endsAt = startedAt + minutesHeld * 60;
  return {
    endsAt,
    isOver: now >= endsAt,
    /** The contract asks for a time later than this, not for this one. */
    canTakeBack: now > endsAt + SETTLE_WINDOW,
  };
}

/** "90 minutes", "2 hours", "2 hours 5 minutes". @param {number} minutes */
export function formatMinutes(minutes) {
  const say = (/** @type {number} */ value, /** @type {string} */ unit) =>
    `${value.toLocaleString('en-US')} ${unit}${value === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return say(rest, 'minute');
  return rest === 0 ? say(hours, 'hour') : `${say(hours, 'hour')} ${say(rest, 'minute')}`;
}

/**
 * @param {bigint} pricePerHour base units of USDG
 * @param {number} minutes
 * @param {number} premiumBps
 */
export const quoteMinutes = (pricePerHour, minutes, premiumBps) =>
  ceilDiv(pricePerHour * BigInt(minutes) * (10_000n + BigInt(premiumBps)), 600_000n);
