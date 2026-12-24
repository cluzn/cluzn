import { readFileSync, readdirSync } from 'node:fs';
import {
  UserRejectedRequestError,
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeErrorResult,
  encodeFunctionResult,
  erc20Abi,
  numberToHex,
} from 'viem';
import { robinhoodTestnet } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBalances } from '../../src/wallet/balances.js';
import { CANCELLED, SENTENCES, explain } from '../../src/wallet/errors.js';
import { allow, createTransactions } from '../../src/wallet/tx.js';

const A = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const B = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const TOKEN = '0x1111111111111111111111111111111111111111';
const SPENDER = '0x2222222222222222222222222222222222222222';
const HASH = /** @type {const} */ (`0x${'ab'.repeat(32)}`);
const SECOND = /** @type {const} */ (`0x${'cd'.repeat(32)}`);

const folder = new URL('../../abi/', import.meta.url);
/** @type {{ name: string, abi: any[] }[]} */
const CONTRACTS = readdirSync(folder)
  .filter((file) => file.endsWith('.json'))
  .map((file) => {
    const content = JSON.parse(readFileSync(new URL(file, folder), 'utf8'));
    return { name: file, abi: Array.isArray(content) ? content : content.abi };
  })
  .filter(({ abi }) => Array.isArray(abi));
const ERRORS = new Map(
  CONTRACTS.flatMap(({ abi }) =>
    abi
      .filter(({ type }) => type === 'error')
      .map((item) => [
        `${item.name}(${item.inputs.map((/** @type {any} */ { type }) => type).join(',')})`,
        item,
      ]),
  ),
);

/** @type {Record<string, unknown>} */
const EXAMPLE = {
  address: A,
  uint256: 5n,
  uint8: 1,
  bytes32: `0x${'11'.repeat(32)}`,
  string: 'x',
};
/** @param {any} item @returns {`0x${string}`} what a contract really answers */
const encoded = (item) =>
  encodeErrorResult({
    abi: [item],
    errorName: item.name,
    args: item.inputs.map((/** @type {any} */ { type }) => EXAMPLE[type]),
  });

/** A chain that answers eth_call with this. @param {(call: any) => unknown} onCall @param {any} [more] */
const chainWith = (onCall, more = {}) =>
  createPublicClient({
    chain: robinhoodTestnet,
    pollingInterval: 5,
    transport: custom(
      {
        async request({ method, params }) {
          if (method === 'eth_call') return onCall(params[0]);
          if (method in more) return more[method](params);
          if (method === 'eth_blockNumber') return '0x64';
          throw new Error(`Not expected: ${method}`);
        },
      },
      { retryCount: 0 },
    ),
  });
/** @param {`0x${string}`} data */
const refuse = (data) => {
  throw Object.assign(new Error('execution reverted'), { code: 3, data });
};

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('error sentences', () => {
  it('exist for every error in abi/, and for no others', () => {
    expect(ERRORS.size).toBeGreaterThan(70);
    expect(Object.keys(SENTENCES).sort()).toEqual([...ERRORS.keys()].sort());
    for (const sentence of Object.values(SENTENCES)) expect(sentence).toMatch(/^[A-Z].*\.$/);
  });

  it.each([...ERRORS])('explains %s as a contract really sends it', async (signature, item) => {
    const client = chainWith(() => refuse(encoded(item)));
    const error = await client
      .simulateContract({
        account: A,
        address: TOKEN,
        // The page may only know a part of the contract, so the error is not in this ABI.
        abi: erc20Abi,
        functionName: 'approve',
        args: [SPENDER, 1n],
      })
      .then(
        () => null,
        (reason) => reason,
      );
    expect(explain(error)).toEqual({ kind: 'failed', text: SENTENCES[signature] });
  });

  it('knows when the visitor said no', () => {
    const answers = [
      new UserRejectedRequestError(new Error('no')),
      { code: 4001, message: 'x' },
      { code: 5000, message: 'User rejected.' },
      new Error('Outer', { cause: { code: 4001 } }),
      new Error('MetaMask Tx Signature: User denied transaction signature.'),
    ];
    for (const answer of answers)
      expect(explain(answer)).toEqual({ kind: 'rejected', text: CANCELLED });
  });

  it('has a sentence for everything else, without technical words', () => {
    const own = /** @type {any} */ ({ code: -32002, message: 'pending' });
    own.cause = own;
    expect(explain(own).text).toMatch(/already asking/);
    expect(explain(Object.assign(new Error('x'), { name: 'HttpRequestError' })).text).toMatch(
      /did not answer/,
    );
    expect(explain({ data: '0xdeadbeef' }).text).toMatch(/refused/);
    for (const odd of [undefined, null, 'text', 7, {}]) expect(explain(odd).kind).toBe('failed');
  });
});

it('reads the balances with one multicall, and leaves out what it does not know', async () => {
  const calls = vi.fn();
  const client = chainWith(({ to, data }) => {
    calls(to, data);
    return encodeFunctionResult({
      abi: [
        {
          type: 'function',
          name: 'aggregate3',
          stateMutability: 'view',
          inputs: [],
          outputs: [
            {
              type: 'tuple[]',
              components: [
                { name: 'success', type: 'bool' },
                { name: 'returnData', type: 'bytes' },
              ],
            },
          ],
        },
      ],
      functionName: 'aggregate3',
      result: [{ success: true, returnData: numberToHex(7n, { size: 32 }) }],
    });
  });
  // No token has an address yet, so only ETH is asked for.
  expect(await readBalances(client, A)).toEqual({ eth: 7n, usdg: null, clzn: null });
  expect(calls).toHaveBeenCalledTimes(1);
});

/** @param {Partial<{ status: string, address: string, allowance: bigint, storage: Map<string, string> }>} [options] */
function setup({ status = 'connected', address = A, allowance = 0n, storage = new Map() } = {}) {
  const state = { status, address };
  const answer = {
    simulate: /** @type {(data: `0x${string}`) => `0x${string}`} */ (
      () => numberToHex(1, { size: 32 })
    ),
    receipt: /** @type {(hash: string) => any} */ (
      (hash) => ({
        transactionHash: hash,
        status: '0x1',
        blockNumber: '0x64',
        blockHash: HASH,
        logs: [],
        type: '0x2',
      })
    ),
  };
  const reader = chainWith(
    ({ data }) => {
      const { functionName } = decodeFunctionData({ abi: erc20Abi, data });
      return functionName === 'allowance'
        ? numberToHex(allowance, { size: 32 })
        : answer.simulate(data);
    },
    {
      eth_getTransactionReceipt: (/** @type {string[]} */ [hash]) => answer.receipt(hash),
      eth_getTransactionByHash: (/** @type {string[]} */ [hash]) => ({
        hash,
        from: A,
        to: TOKEN,
        nonce: '0x1',
        input: '0x',
        value: '0x0',
        type: '0x2',
        blockNumber: null,
      }),
    },
  );
  const hashes = [HASH, SECOND];
  const write = vi.fn(
    async (/** @type {any} */ _request) => hashes[(write.mock.calls.length - 1) % 2],
  );
  const wallet = {
    get: () => state,
    switchNetwork: vi.fn(async () => {
      state.status = 'connected';
    }),
    client: async () => ({ reader: () => reader, write }),
  };
  const onConfirmed = vi.fn();
  const make = () =>
    createTransactions({
      wallet: /** @type {any} */ (wallet),
      chainId: robinhoodTestnet.id,
      storage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => void storage.set(key, value),
        removeItem: (key) => void storage.delete(key),
      },
      onConfirmed,
    });
  return { ...make(), make, state, answer, write, wallet, onConfirmed, storage };
}

/** @type {import('../../src/wallet/tx.js').Step} */
const SEND = {
  label: 'Send 5.00 USDG',
  write: () => ({ address: TOKEN, abi: erc20Abi, functionName: 'transfer', args: [B, 5n] }),
};
const ALLOW = allow({
  token: TOKEN,
  symbol: 'USDG',
  decimals: 6,
  spender: SPENDER,
  amount: 5_000_000n,
});

describe('runSteps', () => {
  it('checks, asks, sends and waits, one step after the other', async () => {
    const { runSteps, write, onConfirmed, storage } = setup();
    /** @type {string[]} */
    const seen = [];
    const outcome = await runSteps([ALLOW, SEND], {
      onChange: (steps) => seen.push(steps.map(({ state }) => state).join(' ')),
    });
    expect(outcome).toEqual({ status: 'confirmed', hash: SECOND });
    expect(seen).toEqual([
      'check waiting',
      'check waiting',
      'confirm waiting',
      'sent waiting',
      'confirmed waiting',
      'confirmed check',
      'confirmed confirm',
      'confirmed sent',
      'confirmed confirmed',
    ]);
    // The exact amount, never an endless one.
    expect(write.mock.calls[0][0]).toMatchObject({
      functionName: 'approve',
      args: [SPENDER, 5_000_000n],
    });
    expect(ALLOW.label).toBe('Allow 5.00 USDG');
    expect(onConfirmed).toHaveBeenCalledTimes(2);
    expect(storage.size).toBe(0);
  });

  it('does not ask for an allowance that is already there', async () => {
    const { runSteps, write } = setup({ allowance: 5_000_000n });
    await runSteps([ALLOW, SEND]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0].functionName).toBe('transfer');
  });

  it('never asks the wallet when the contract would refuse', async () => {
    const { runSteps, write, answer } = setup();
    answer.simulate = () => refuse(encoded(ERRORS.get('NotEnoughLiquidity()')));
    const outcome = await runSteps([SEND]);
    expect(outcome).toEqual({ status: 'failed', message: SENTENCES['NotEnoughLiquidity()'] });
    expect(write).not.toHaveBeenCalled();
  });

  it('does not call it an error when the visitor cancels', async () => {
    const { runSteps, write, storage } = setup();
    write.mockRejectedValueOnce(new UserRejectedRequestError(new Error('no')));
    /** @type {any} */
    let last;
    expect(await runSteps([SEND], { onChange: (steps) => (last = steps) })).toEqual({
      status: 'rejected',
      message: CANCELLED,
    });
    expect(last[0]).toMatchObject({ state: 'rejected', message: CANCELLED });
    expect(storage.size).toBe(0);
    expect((await runSteps([SEND])).status).toBe('confirmed');
  });

  it('treats a reverted receipt as a failure and stops there', async () => {
    const { runSteps, answer, onConfirmed, write } = setup();
    const { receipt } = answer;
    answer.receipt = (hash) => ({ ...receipt(hash), status: '0x0' });
    expect(await runSteps([SEND, ALLOW])).toMatchObject({ status: 'failed', hash: HASH });
    expect(write).toHaveBeenCalledTimes(1);
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('sends once after a double click', async () => {
    const { runSteps, write } = setup();
    const [first, second] = await Promise.all([runSteps([SEND]), runSteps([SEND])]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('goes on after a reload instead of sending again', async () => {
    const { runSteps, make, write, answer, storage, onConfirmed } = setup();
    const { receipt } = answer;
    /** @type {() => void} */
    let sent = () => {};
    const isSent = new Promise((resolve) => (sent = () => resolve(undefined)));
    let mined = false;
    answer.receipt = (hash) => (mined ? receipt(hash) : null);
    void runSteps([SEND], { onChange: ([{ state }]) => state === 'sent' && sent() });
    await isSent;
    expect([...storage.values()].join()).toContain(HASH);

    // The new page knows nothing but the storage.
    const page = make();
    const tell = vi.fn();
    const watching = page.resume(tell);
    const again = page.runSteps([SEND]);
    mined = true;
    await watching;
    expect(tell).toHaveBeenCalledWith('Send 5.00 USDG', { status: 'confirmed', hash: HASH });
    expect(await again).toEqual({ status: 'confirmed', hash: HASH });
    expect(write).toHaveBeenCalledTimes(1);
    expect(onConfirmed).toHaveBeenCalled();
    expect(storage.size).toBe(0);
  });

  it('switches the network first, and stops when the visitor does not want to', async () => {
    const { runSteps, wallet, write, state } = setup({ status: 'wrongNetwork' });
    wallet.switchNetwork.mockRejectedValueOnce({ code: 4001 });
    expect((await runSteps([SEND])).status).toBe('rejected');
    expect(write).not.toHaveBeenCalled();
    expect((await runSteps([SEND])).status).toBe('confirmed');
    expect(state.status).toBe('connected');
  });

  it('stops when the account changes on the way, or none is connected', async () => {
    const { runSteps, answer, state, write } = setup();
    answer.simulate = () => {
      state.address = B;
      return numberToHex(1, { size: 32 });
    };
    expect(await runSteps([SEND])).toMatchObject({
      status: 'failed',
      message: /** @type {any} */ (expect.stringMatching(/account/)),
    });
    state.address = /** @type {any} */ (null);
    expect((await runSteps([SEND])).message).toBe('Connect a wallet first.');
    expect(write).not.toHaveBeenCalled();
  });

  it('is not disturbed by broken storage', async () => {
    const { runSteps } = setup({ storage: new Map([['cluzn.transactions', '{"a":']]) });
    expect((await runSteps([SEND])).status).toBe('confirmed');
  });
});
