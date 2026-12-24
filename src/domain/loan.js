// What a loan costs, exactly as CluznPool and CluznBacker count it. Amounts are base units of USDG,
// times are seconds, as on the chain.

const BPS = 10_000n;

/** What every backing contract starts with. The admin can change it, so live terms win. */
export const DEFAULT_TERMS = Object.freeze({ feeBps: 200, term: 30 * 86_400 });

/** Seconds between the due date and the moment anyone may mark the loan as defaulted. */
export const GRACE = 3 * 86_400;

/** Division that rounds up, like Math.mulDiv with Rounding.Ceil. @param {bigint} a @param {bigint} b */
export const ceilDiv = (a, b) => (a + b - 1n) / b;

/** @param {bigint} amount @param {number} feeBps */
export const feeFor = (amount, feeBps) => ceilDiv(amount * BigInt(feeBps), BPS);

/** What a backer has to lock before a line of this size opens. @param {bigint} limit @param {number} feeBps */
export const coverageFor = (limit, feeBps) => limit + feeFor(limit, feeBps);

/**
 * @param {{ amount: bigint, feeBps: number, term: number, drawnAt: number }} loan
 * @returns {{ receive: bigint, fee: bigint, repay: bigint, dueAt: number, defaultAt: number }}
 *   defaultAt: from the second after this one the loan can be marked as defaulted
 */
export function quoteLoan({ amount, feeBps, term, drawnAt }) {
  if (amount <= 0n) throw new RangeError('A loan is more than zero');
  const fee = feeFor(amount, feeBps);
  const dueAt = drawnAt + term;
  return { receive: amount, fee, repay: amount + fee, dueAt, defaultAt: dueAt + GRACE };
}
