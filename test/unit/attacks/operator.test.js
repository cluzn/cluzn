// The operator console asks the chain what a transaction did. Anybody can send one to our contracts.
import { encodeFunctionData } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { createComputeReader } from '../../../server/compute-chain.js';

const COMPUTE = '0x00000000000000000000000000000000000000c0';
vi.mock('../../../src/config/addresses.js', () => ({
  getAddress: (/** @type {string} */ name) =>
    name === 'CluznCompute' ? COMPUTE : `0x${'9'.repeat(40)}`,
}));

/** @param {object} transaction @param {string} [status] */
const reader = (transaction, status = 'success') =>
  createComputeReader(
    /** @type {any} */ ({
      getTransaction: async () => ({ from: `0x${'A1'.repeat(20)}`, to: COMPUTE, ...transaction }),
      getTransactionReceipt: async () => ({ status }),
    }),
    {
      chainId: 1,
      fail: (what, error) => {
        throw new Error(what, { cause: error });
      },
    },
  );
const HASH = /** @type {const} */ (`0x${'1'.repeat(64)}`);
const abi = /** @type {const} */ ([
  {
    type: 'function',
    name: 'start',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'jobId', type: 'uint256' }],
    outputs: [],
  },
]);

describe('a transaction that somebody sent', () => {
  it('counts for nothing when it calls what the contract does not have', async () => {
    for (const input of ['0x', '0xdeadbeef', `0xdeadbeef${'00'.repeat(32)}`]) {
      expect(await reader({ input }).sent(HASH), input).toBeNull();
    }
  });

  it('counts for nothing when it failed or went to another contract', async () => {
    const input = encodeFunctionData({ abi, functionName: 'start', args: [1n] });
    expect(await reader({ input }, 'reverted').sent(HASH)).toBeNull();
    expect(await reader({ input, to: `0x${'5'.repeat(40)}` }).sent(HASH)).toBeNull();
    expect(await reader({ input, to: null }).sent(HASH)).toBeNull();
  });
});
