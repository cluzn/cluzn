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

/**
 * @param {bigint} pricePerHour base units of USDG
 * @param {number} minutes
 * @param {number} premiumBps
 */
export const quoteMinutes = (pricePerHour, minutes, premiumBps) =>
  ceilDiv(pricePerHour * BigInt(minutes) * (10_000n + BigInt(premiumBps)), 600_000n);
