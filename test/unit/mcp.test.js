import { readFileSync, readdirSync } from 'node:fs';
import { parseAbi, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import { abiText } from '../../server/mcp/abi-text.js';
import { ABIS } from '../../server/mcp/contracts.js';
import { CONTRACT_JOBS } from '../../src/config/contract-jobs.js';

/** What a program needs to call something. The names of the Solidity types are only for people. */
const withoutTypes = (/** @type {any} */ value) =>
  JSON.parse(JSON.stringify(value, (key, item) => (key === 'internalType' ? undefined : item)));

/** viem leaves these out where the compiler writes them. @param {any} item */
const essence = ({ type, name, inputs, outputs, stateMutability }) => {
  const names = (/** @type {any[]} */ list = []) =>
    list.map(function walk({ name: own = '', type: kind, indexed = false, components = [] }) {
      return [own, kind, indexed, components.map(walk)];
    });
  return { type, name, inputs: names(inputs), outputs: names(outputs), stateMutability };
};

describe('ABIs as text', () => {
  it.each(Object.entries(ABIS))('%s says the same as its JSON', (_name, abi) => {
    const back = parseAbi(/** @type {any} */ (abiText(abi)));
    expect(back.map(essence)).toEqual(withoutTypes(abi).map(essence));
    const selectors = (/** @type {readonly any[]} */ list) =>
      list.filter(({ type }) => type === 'function').map((item) => toFunctionSelector(item));
    expect(selectors(back)).toEqual(selectors(abi));
  });

  it('has every contract, each with a job', () => {
    const files = readdirSync('abi').filter((file) => file.startsWith('Cluzn'));
    const names = files.map((file) => file.replace('.json', '')).sort();
    expect(CONTRACT_JOBS.map(([name]) => name).sort()).toEqual(names);
    expect(Object.keys(ABIS).sort()).toEqual([...names, 'usdg'].sort());
    expect(ABIS.CluznPool).toEqual(JSON.parse(readFileSync('abi/CluznPool.json', 'utf8')));
  });
});
