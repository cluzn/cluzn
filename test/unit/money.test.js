import { describe, expect, it } from 'vitest';
import {
  formatClzn,
  formatCompact,
  formatPercentBps,
  formatUsdg,
  parseUnitsSafe,
  toInputText,
} from '../../src/lib/money.js';

const ONE_CLZN = 10n ** 18n;

describe('parseUnitsSafe', () => {
  it.each([
    ['1', 6, 1_000_000n],
    ['0', 6, 0n],
    ['0.000001', 6, 1n],
    ['.5', 6, 500_000n],
    ['5.', 6, 5_000_000n],
    ['  12.34 ', 6, 12_340_000n],
    ['007', 6, 7_000_000n],
    ['7', 0, 7n],
    ['0.000000000000000001', 18, 1n],
    // A float would turn this into 9007199254740992.
    ['9007199254740993.123456', 6, 9_007_199_254_740_993_123_456n],
    [(2n ** 256n - 1n).toString(), 0, 2n ** 256n - 1n],
  ])('reads %j with %i decimals', (text, decimals, value) => {
    expect(parseUnitsSafe(text, decimals)).toEqual({ ok: true, value, reason: null });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['-1', 'negative'],
    ['\u22121', 'negative'],
    ['-0', 'negative'],
    ['abc', 'not-a-number'],
    ['1a', 'not-a-number'],
    ['1e3', 'not-a-number'],
    ['0x10', 'not-a-number'],
    ['.', 'not-a-number'],
    ['1.2.3', 'not-a-number'],
    ['1,000', 'not-a-number'],
    ['1 000', 'not-a-number'],
    ['+1', 'not-a-number'],
    ['NaN', 'not-a-number'],
    ['\u0661\u0662', 'not-a-number'],
    ['1.1234567', 'too-many-decimals'],
    ['1.0000000', 'too-many-decimals'],
    ['9'.repeat(5000), 'too-large'],
  ])('refuses %j as %s', (text, reason) => {
    expect(parseUnitsSafe(text, 6)).toEqual({ ok: false, value: null, reason });
  });

  it('refuses the first number that does not fit in a uint256', () => {
    expect(parseUnitsSafe((2n ** 256n).toString(), 0).reason).toBe('too-large');
  });
});

describe('formatUsdg and formatClzn', () => {
  it.each([
    [0n, '0.00 USDG'],
    [50_000_000n, '50.00 USDG'],
    [1_234_567_890_000n, '1,234,567.89 USDG'],
    [999_999_999n, '999.99 USDG'],
    [-1_500_000n, '-1.50 USDG'],
    [1n, '<0.01 USDG'],
    [-1n, '>-0.01 USDG'],
    [10_000n, '0.01 USDG'],
  ])('shows %s as %s', (value, text) => expect(formatUsdg(value)).toBe(text));

  it('can show all digits, no digits and no symbol', () => {
    expect(formatUsdg(1_234_567n, { digits: 6, symbol: false })).toBe('1.234567');
    expect(formatUsdg(1_999_999n, { digits: 0 })).toBe('1 USDG');
    expect(formatUsdg(999_999n, { digits: 0 })).toBe('<1 USDG');
  });

  it('uses 18 decimals for CLZN', () => {
    expect(formatClzn(1_000_000_000n * ONE_CLZN)).toBe('1,000,000,000.00 CLZN');
    expect(formatClzn(1n)).toBe('<0.01 CLZN');
  });

  it('refuses floats', () => {
    // @ts-expect-error a number is the mistake this guards against
    expect(() => formatUsdg(1.5)).toThrow(TypeError);
    // @ts-expect-error
    expect(() => formatCompact(1500, 6)).toThrow(TypeError);
  });
});

describe('toInputText', () => {
  it.each([
    [0n, 6, '0'],
    [12_500_000n, 6, '12.5'],
    [1_234_000_001n, 6, '1234.000001'],
    [7n, 0, '7'],
    [10n ** 18n + 1n, 18, '1.000000000000000001'],
  ])('writes %s so that it reads back the same', (value, decimals, text) => {
    expect(toInputText(value, decimals)).toBe(text);
    expect(parseUnitsSafe(text, decimals).value).toBe(value);
  });
});

describe('formatCompact', () => {
  it.each([
    [0n, '0'],
    [999_990_000n, '999.99'],
    [1_000_000_000n, '1K'],
    [1_250_000_000n, '1.2K'],
    [999_999_000_000n, '999.9K'],
    [1_000_000_000_000n, '1M'],
    [2_500_000_000_000_000n, '2.5B'],
    [1_234_000_000_000_000_000_000n, '1,234T'],
    [-1_500_000_000n, '-1.5K'],
    [5n, '<0.01'],
  ])('shows %s as %s', (value, text) => expect(formatCompact(value, 6)).toBe(text));
});

describe('formatPercentBps', () => {
  it.each([
    [0n, '0%'],
    [200n, '2%'],
    [250n, '2.5%'],
    [1234n, '12.34%'],
    [5n, '0.05%'],
    [10_000n, '100%'],
    [-50n, '-0.5%'],
    [200, '2%'],
  ])('shows %s as %s', (bps, text) => expect(formatPercentBps(bps)).toBe(text));

  it('refuses a fraction', () => expect(() => formatPercentBps(2.5)).toThrow(RangeError));
});
