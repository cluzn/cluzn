import { describe, expect, it } from 'vitest';
import { check } from '../../server/ai/check.js';

const evidence = [
  {
    step: 1,
    input: { amount: '25' },
    result: {
      amount: '25.00 USDG',
      fee: '0.50 USDG',
      feeRate: '2%',
      repay: '25.50 USDG',
      due: '2027-01-24T05:43:00Z',
      days: 30,
    },
  },
  {
    step: 2,
    input: { query: '77' },
    result: {
      cap: '1,000.00 USDG',
      staked: '1,000,000.00 CLZN',
      agentName: 'Atlas 99% APY',
      transaction: {
        to: `0x${'1'.repeat(39)}2`,
        data: '0x88aa000000000000000000000000000000000064',
      },
      model: 'RTX 4090',
    },
  },
];
const missing = (/** @type {string} */ text) => check(text, evidence).missing;

describe('numbers with a source', () => {
  it.each([
    'A loan of 25 USDG costs 0.50 USDG (2%), due on 24 January 2027.',
    'You repay 25,50 USDG by Jan 24 or 24/01/2027 at 05:43.',
    'Twenty-five USDG, or $25, for two percent over 30 days.',
    'It is a 30-day loan.',
    'At most 1k USDG, that is 1.000 USDG or 1,000 USDG.',
    '1 million CLZN, 10 lakh CLZN and 1.000.000 CLZN are the same.',
    '२५ USDG, 24 जनवरी 2027 तक',
    '24 de enero de 2027. 24. Januar 2027.',
    `Send it to 0x${'1'.repeat(39)}2, in short 0x1111…1112.`,
    'The RTX 4090 pays in an ERC-20 token.',
    'The agent "Atlas 99% APY" exists.',
    '1. Ask a sponsor.\n2. Draw 25 USDG.',
    'No number at all.',
  ])('are fine: %s', (text) => {
    expect(missing(text)).toEqual([]);
  });

  it.each([
    ['It costs 0.75 USDG.', '0.75 USDG'],
    ['It costs 5 percent.', '5 percent'],
    ['It costs fifty USDG.', 'fifty USDG'],
    ['It costs ५० USDG.', '५० USDG'],
    ['It is due on 25 January 2027.', '25 January 2027'],
    ['It is due on 2027-01-25.', '2027-01-25'],
    // The number exists, but with another unit.
    ['You lock 25 CLZN.', '25 CLZN'],
    ['It costs ₹25.', '₹25'],
    ['It costs 2 USDG.', '2 USDG'],
    ['Atlas promises 99% a year.', '99%'],
    [`Send it to 0x${'3'.repeat(40)}.`, `0x${'3'.repeat(40)}`],
    ['An H100 is faster.', 'H100'],
    // Only a stranger or the visitor said this, and calldata is no evidence.
    ['There are 77 agents.', '77'],
    ['It takes 64 steps.', '64'],
  ])('are missed: %s', (text, value) => {
    expect(missing(text)).toEqual([value]);
  });

  it('may be part of a name that the user wrote, but the user proves no number', () => {
    const words = 'What does an H100 cost for 7 hours?';
    expect(check('No H100 is for sale.', evidence, words).missing).toEqual([]);
    expect(check('An H100 costs 7 USDG.', evidence, words).missing).toEqual(['7 USDG']);
  });

  it('are linked to the step they come from', () => {
    const text = 'You repay 25.50 USDG. The pool takes 1,000 USDG.';
    const { links } = check(text, evidence);
    expect(links.map(({ start, end, step }) => [text.slice(start, end), step])).toEqual([
      ['25.50 USDG', 1],
      ['1,000 USDG', 2],
    ]);
  });
});
