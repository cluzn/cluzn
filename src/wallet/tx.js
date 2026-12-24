// Every transaction of the site goes through runSteps(). It checks first, asks the wallet once, and
// says what happened in the end.
import { encodeFunctionData, erc20Abi, keccak256 } from 'viem';
import { formatExact } from '../lib/money.js';
import { PlainError, explain } from './errors.js';
import { TRANSACTIONS } from './storage.js';

/** After this long we stop looking, but the transaction can still be confirmed later. */
const PATIENCE = 120_000;
const FORGET_AFTER = 24 * 60 * 60 * 1000;

/** @typedef {'waiting' | 'check' | 'confirm' | 'sent' | 'confirmed' | 'failed' | 'rejected'} StepState */
/** @typedef {{ label: string, state: StepState, hash?: `0x${string}`, message?: string }} StepView */
/** @typedef {{ address: `0x${string}`, abi: import('viem').Abi, functionName: string, args?: readonly unknown[], value?: bigint }} Call */
/** @typedef {{ account: `0x${string}`, reader: import('viem').PublicClient }} StepContext */
/**
 * @typedef {object} Step
 * @property {string} label what it does with the money, for example "Lend 50.00 USDG"
 * @property {(context: StepContext) => Promise<any>} [prepare] reads what the call needs. Returns SKIP when
 *   nothing has to be sent.
 * @property {(prepared: any, context: StepContext) => Call} write
 */
/** @typedef {{ status: 'confirmed' | 'failed' | 'rejected' | 'pending', hash?: `0x${string}`, message?: string }} Outcome */
/** @typedef {{ print: string, hash: `0x${string}`, chainId: number, label: string, at: number }} Entry */

export const SKIP = Symbol('nothing to send');

/**
 * Lets a contract take exactly this many tokens, and asks only when it may not take that many yet.
 *
 * @param {{ token: `0x${string}`, symbol: string, decimals: number, spender: `0x${string}`, amount: bigint }} options
 * @returns {Step}
 */
export const allow = ({ token, symbol, decimals, spender, amount }) => ({
  label: `Allow ${formatExact(amount, decimals)} ${symbol}`,
  async prepare({ account, reader }) {
    const allowed = await reader.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [account, spender],
    });
    return allowed >= amount ? SKIP : null;
  },
  write: () => ({
    address: token,
    abi: erc20Abi,
    functionName: 'approve',
    args: [spender, amount],
  }),
});

/** @param {Call} call @param {string} account @param {number} chainId */
const printOf = ({ address, abi, functionName, args = [], value = 0n }, account, chainId) =>
  keccak256(
    new TextEncoder().encode(
      [
        chainId,
        account,
        address,
        value,
        encodeFunctionData({ abi, functionName, args: /** @type {any} */ (args) }),
      ]
        .join('|')
        .toLowerCase(),
    ),
  );

/** Remembers what was sent and is not confirmed yet, also after the page was loaded again.
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} storage */
function createJournal(storage) {
  /** @returns {Entry[]} */
  const read = () => {
    try {
      const list = JSON.parse(storage.getItem(TRANSACTIONS) ?? '[]');
      return list.filter((/** @type {Entry} */ { at }) => Date.now() - at < FORGET_AFTER);
    } catch {
      // Someone else wrote into our place. An empty list is the only thing we can trust.
      return [];
    }
  };
  const write = (/** @type {Entry[]} */ list) =>
    list.length > 0
      ? storage.setItem(TRANSACTIONS, JSON.stringify(list))
      : storage.removeItem(TRANSACTIONS);
  return {
    read,
    add: (/** @type {Entry} */ entry) => write([...read(), entry]),
    remove: (/** @type {string} */ print) => write(read().filter((entry) => entry.print !== print)),
  };
}

/**
 * @param {object} parts
 * @param {import('./state.js').Wallet} parts.wallet
 * @param {number} parts.chainId
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} parts.storage
 * @param {() => void} parts.onConfirmed for the balances, the tables and the agents in the hero
 */
export function createTransactions({ wallet, chainId, storage, onConfirmed }) {
  const journal = createJournal(storage);
  /** @type {Map<string, { result: Promise<Outcome>, listeners: Set<(steps: StepView[]) => void>, view: () => StepView[] }>} */
  const running = new Map();

  /** The account and the network can change at any moment, so this is asked again before each request.
   * @param {`0x${string}`} [expected] */
  const checkWallet = async (expected) => {
    if (wallet.get().status === 'wrongNetwork') await wallet.switchNetwork();
    const { status, address } = wallet.get();
    if (!address) throw new PlainError('Connect a wallet first.');
    if (status === 'wrongNetwork') {
      throw new PlainError('Switch to Robinhood Chain in your wallet first.');
    }
    if (expected && address !== expected) {
      throw new PlainError('The account in your wallet changed. Start again with this one.');
    }
    return address;
  };

  /**
   * @param {import('viem').PublicClient} reader
   * @param {Entry} entry
   * @returns {Promise<Outcome>}
   */
  const follow = async (reader, { hash, print }) => {
    /** @type {string | null} */
    let replaced = null;
    try {
      const receipt = await reader.waitForTransactionReceipt({
        hash,
        timeout: PATIENCE,
        onReplaced: ({ reason }) => {
          replaced = reason;
        },
      });
      journal.remove(print);
      const final = receipt.transactionHash;
      if (replaced === 'cancelled') {
        const message = 'You cancelled it in your wallet. Only the network fee was taken.';
        return { status: 'rejected', hash: final, message };
      }
      if (replaced === 'replaced') {
        const message = 'Your wallet sent something else in its place. This was not done.';
        return { status: 'failed', hash: final, message };
      }
      if (receipt.status === 'reverted') {
        const message = 'The contract refused it. Only the network fee was taken.';
        return { status: 'failed', hash: final, message };
      }
      return { status: 'confirmed', hash: final };
    } catch (error) {
      // It was sent, so this is not a failure. It stays in the journal.
      console.warn('The transaction is not confirmed yet', error);
      const message = 'It was sent, but is not confirmed yet. Look at it on the explorer.';
      return { status: 'pending', hash, message };
    }
  };

  /**
   * @param {Step[]} steps
   * @param {(index: number, change: Partial<StepView>) => void} show
   * @returns {Promise<Outcome>}
   */
  const run = async (steps, show) => {
    let index = 0;
    try {
      show(0, { state: 'check' });
      const account = await checkWallet();
      const { reader: getReader, write } = await wallet.client();
      const reader = getReader();
      /** @type {Outcome} */
      let last = { status: 'confirmed' };
      for (; index < steps.length; index += 1) {
        const step = steps[index];
        show(index, { state: 'check' });
        const context = { account, reader };
        const prepared = await step.prepare?.(context);
        if (prepared === SKIP) {
          show(index, { state: 'confirmed', message: 'Already done.' });
          continue;
        }
        const call = step.write(prepared, context);
        const print = printOf(call, account, chainId);
        let entry = journal.read().find((item) => item.print === print);
        if (!entry) {
          const { request } = await reader.simulateContract(
            /** @type {any} */ ({ ...call, account }),
          );
          await checkWallet(account);
          show(index, { state: 'confirm' });
          const hash = await write(request);
          entry = { print, hash, chainId, label: step.label, at: Date.now() };
          journal.add(entry);
        }
        show(index, { state: 'sent', hash: entry.hash });
        last = await follow(reader, entry);
        if (last.status !== 'confirmed') {
          const state = last.status === 'pending' ? 'sent' : last.status;
          show(index, { state, hash: last.hash, message: last.message });
          return last;
        }
        show(index, { state: 'confirmed', hash: last.hash });
        onConfirmed();
      }
      return last;
    } catch (error) {
      const { kind, text } = explain(error);
      if (kind === 'failed') console.warn('A step did not work', error);
      show(index, { state: kind, message: text });
      return { status: kind, message: text };
    }
  };

  return {
    /**
     * @param {Step[]} steps in the order they have to happen
     * @param {{ onChange?: (steps: StepView[]) => void }} [options]
     * @returns {Promise<Outcome>} never throws
     */
    runSteps(steps, { onChange = () => {} } = {}) {
      const key = steps.map(({ label }) => label).join('|');
      const twin = running.get(key);
      if (twin) {
        // A second press on the same button watches the first one instead of sending again.
        twin.listeners.add(onChange);
        onChange(twin.view());
        return twin.result;
      }
      /** @type {StepView[]} */
      let view = steps.map(({ label }) => ({ label, state: 'waiting' }));
      const listeners = new Set([onChange]);
      const result = run(steps, (index, change) => {
        view = view.map((step, i) => (i === index ? { ...step, ...change } : step));
        for (const listener of listeners) listener(view);
      }).finally(() => running.delete(key));
      running.set(key, { result, listeners, view: () => view });
      return result;
    },

    /**
     * Goes on watching what an earlier page sent.
     *
     * @param {(label: string, outcome: Outcome) => void} tell
     */
    async resume(tell) {
      const waiting = journal.read().filter((entry) => entry.chainId === chainId);
      if (waiting.length === 0) return;
      const { reader } = await wallet.client();
      await Promise.all(
        waiting.map(async (entry) => {
          const outcome = await follow(reader(), entry);
          if (outcome.status === 'confirmed') onConfirmed();
          tell(entry.label, outcome);
        }),
      );
    },
  };
}
