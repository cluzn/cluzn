// Money is BigInt in base units from the first key press to the last. No float ever holds an amount.

export const USDG_DECIMALS = 6;
export const CLZN_DECIMALS = 18;

const MAX_UINT256 = 2n ** 256n - 1n;
const COMPACT_STEPS = /** @type {const} */ ([
  [10n ** 12n, 'T'],
  [10n ** 9n, 'B'],
  [10n ** 6n, 'M'],
  [10n ** 3n, 'K'],
]);

/** @typedef {'empty' | 'negative' | 'not-a-number' | 'too-many-decimals' | 'too-large'} ParseReason */
/**
 * @typedef {{ ok: true, value: bigint, reason: null } | { ok: false, value: null, reason: ParseReason }} ParseResult
 */

/** @param {ParseReason} reason @returns {ParseResult} */
const refuse = (reason) => ({ ok: false, value: null, reason });

/**
 * Reads what someone typed into an amount field. Commas are refused instead of guessed at, because
 * "1,500" is fifteen hundred in one country and one and a half in another.
 *
 * @param {string} text
 * @param {number} decimals
 * @returns {ParseResult}
 */
export function parseUnitsSafe(text, decimals) {
  const trimmed = text.trim();
  if (trimmed === '') return refuse('empty');
  if (/^[-\u2212]/.test(trimmed)) return refuse('negative');

  const match = /^(\d*)(?:\.(\d*))?$/.exec(trimmed);
  const whole = match?.[1] ?? '';
  const fraction = match?.[2] ?? '';
  if (!match || whole + fraction === '') return refuse('not-a-number');
  if (fraction.length > decimals) return refuse('too-many-decimals');

  const digits = (whole + fraction.padEnd(decimals, '0')).replace(/^0+(?=\d)/, '');
  // The length is checked first so that a pasted novel of digits is never turned into a number.
  if (digits.length > 78 || BigInt(digits || '0') > MAX_UINT256) return refuse('too-large');
  return { ok: true, value: BigInt(digits || '0'), reason: null };
}

/** @param {bigint} value */
function assertBigInt(value) {
  if (typeof value !== 'bigint') throw new TypeError('Amounts must be BigInt in base units');
}

/**
 * The whole amount as someone would type it: every digit, no commas, no padding. parseUnitsSafe reads
 * it back to the same value.
 *
 * @param {bigint} value
 * @param {number} decimals
 */
export function toInputText(value, decimals) {
  assertBigInt(value);
  const unit = 10n ** BigInt(decimals);
  const fraction = decimals
    ? (value % unit).toString().padStart(decimals, '0').replace(/0+$/, '')
    : '';
  return `${value / unit}${fraction && `.${fraction}`}`;
}

/** @param {bigint} whole */
const groupThousands = (whole) => whole.toString().replace(/\B(?=(\d{3})+$)/g, ',');

/**
 * Cuts instead of rounding, so the site never shows more money than there is.
 *
 * @param {bigint} value
 * @param {number} decimals
 * @param {number} digits
 */
export function formatFixed(value, decimals, digits) {
  assertBigInt(value);
  const size = value < 0n ? -value : value;
  const sign = value < 0n ? '-' : '';
  const shown = size / 10n ** BigInt(decimals - digits);
  if (shown === 0n && size > 0n) {
    // "0.00" would say there is nothing.
    const smallest = digits === 0 ? '1' : `0.${'1'.padStart(digits, '0')}`;
    return value < 0n ? `>-${smallest}` : `<${smallest}`;
  }
  const scale = 10n ** BigInt(digits);
  const fraction = digits === 0 ? '' : `.${(shown % scale).toString().padStart(digits, '0')}`;
  return `${sign}${groupThousands(shown / scale)}${fraction}`;
}

/**
 * Every digit there is, and at least two: "5.10", "1.259259". For sums that have to add up on screen.
 *
 * @param {bigint} value base units
 * @param {number} decimals
 */
export function formatExact(value, decimals) {
  const [whole, fraction = ''] = toInputText(value, decimals).split('.');
  return `${groupThousands(BigInt(whole))}.${fraction.padEnd(2, '0')}`;
}

/**
 * @param {bigint} value base units
 * @param {{ digits?: number, symbol?: boolean }} [options] digits: 0 to 6
 */
export const formatUsdg = (value, { digits = 2, symbol = true } = {}) =>
  formatFixed(value, USDG_DECIMALS, digits) + (symbol ? ' USDG' : '');

/**
 * @param {bigint} value base units
 * @param {{ digits?: number, symbol?: boolean }} [options] digits: 0 to 18
 */
export const formatClzn = (value, { digits = 2, symbol = true } = {}) =>
  formatFixed(value, CLZN_DECIMALS, digits) + (symbol ? ' CLZN' : '');

/**
 * 1234567 USDG becomes "1.2M". Cut, not rounded, and without a trailing ".0".
 *
 * @param {bigint} value base units
 * @param {number} decimals
 */
export function formatCompact(value, decimals) {
  assertBigInt(value);
  const size = value < 0n ? -value : value;
  const sign = value < 0n ? '-' : '';
  const unit = 10n ** BigInt(decimals);
  for (const [step, letter] of COMPACT_STEPS) {
    if (size < step * unit) continue;
    const tenths = (size * 10n) / (step * unit);
    const fraction = tenths % 10n === 0n ? '' : `.${tenths % 10n}`;
    return `${sign}${groupThousands(tenths / 10n)}${fraction}${letter}`;
  }
  return formatFixed(value, decimals, Math.min(decimals, 2)).replace(/\.00$/, '');
}

/**
 * 250 basis points become "2.5%". Small Solidity integers arrive from the chain as plain numbers, so
 * whole numbers are accepted too. BigInt() throws on anything with a fraction.
 *
 * @param {bigint | number} bps
 */
export function formatPercentBps(bps) {
  const value = BigInt(bps);
  const size = value < 0n ? -value : value;
  const fraction = (size % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${groupThousands(size / 100n)}${fraction && `.${fraction}`}%`;
}
