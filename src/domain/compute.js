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

/**
 * @param {bigint} pricePerHour base units of USDG
 * @param {number} minutes
 * @param {number} premiumBps
 */
export const quoteMinutes = (pricePerHour, minutes, premiumBps) =>
  ceilDiv(pricePerHour * BigInt(minutes) * (10_000n + BigInt(premiumBps)), 600_000n);
