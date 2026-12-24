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

/**
 * The largest line that this much coverage can back: its limit plus the fee, rounded up, still fits.
 *
 * @param {bigint} coverage @param {number} feeBps
 */
export function limitFor(coverage, feeBps) {
  const limit = (coverage * BPS) / (BPS + BigInt(feeBps));
  return coverageFor(limit + 1n, feeBps) <= coverage ? limit + 1n : limit;
}

/**
 * The largest line that a locked token can back, like CluznCollateral.quote.
 *
 * @param {{ amount: bigint, decimals: number, price: { answer: bigint, decimals: number }, ltvBps: number, feeBps: number }} position
 */
export function collateralLimit({ amount, decimals, price, ltvBps, feeBps }) {
  const value = (amount * price.answer * 1_000_000n) / 10n ** BigInt(decimals + price.decimals);
  return limitFor((value * BigInt(ltvBps)) / BPS, feeBps);
}

/**
 * How much of a line can be drawn now. The pool keeps a part for lenders who want to leave.
 *
 * @param {{ limit: bigint, idle: bigint, principal: bigint, maxUtilizationBps: number }} pool
 */
export function drawable({ limit, idle, principal, maxUtilizationBps }) {
  const most = ((idle + principal) * BigInt(maxUtilizationBps)) / BPS - principal;
  const free = most < idle ? most : idle;
  if (free <= 0n) return 0n;
  return free < limit ? free : limit;
}

/** Seconds before the due date in which a loan is called due soon. */
export const SOON = 3 * 86_400;

/**
 * What to call a line now. `grace`: the due date has passed, but nobody can mark the loan as defaulted
 * yet. `late`: anybody can.
 *
 * @param {{ status: 'none' | 'open' | 'drawn' | 'defaulted' | 'closed', dueAt: number }} line
 * @param {number} now seconds
 * @returns {'open' | 'drawn' | 'dueSoon' | 'grace' | 'late' | 'defaulted' | 'closed'}
 */
export function lineState({ status, dueAt }, now) {
  if (status === 'none') throw new RangeError('There is no such line');
  if (status !== 'drawn') return status;
  if (now > dueAt + GRACE) return 'late';
  if (now > dueAt) return 'grace';
  return dueAt - now <= SOON ? 'dueSoon' : 'drawn';
}
