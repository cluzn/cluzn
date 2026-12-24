import { findAddress } from '../config/addresses.js';
import { createStore } from '../lib/store.js';

/** @typedef {{ eth: bigint | null, usdg: bigint | null, clzn: bigint | null }} Balances null: not known. Never shown as zero. */

/** @type {Balances} */
export const UNKNOWN = Object.freeze({ eth: null, usdg: null, clzn: null });

const BALANCE_OF = /** @type {const} */ ([
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
]);
const ETH_BALANCE = /** @type {const} */ ([
  {
    type: 'function',
    name: 'getEthBalance',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
]);

/**
 * All in one call, so all from the same block. A token without an address yet stays unknown.
 *
 * @param {import('viem').PublicClient} reader
 * @param {`0x${string}`} account
 * @returns {Promise<Balances>}
 */
export async function readBalances(reader, account) {
  const chainId = /** @type {number} */ (reader.chain?.id);
  const multicall3 = reader.chain?.contracts?.multicall3?.address;
  /** @type {[keyof Balances, any][]} */
  const wanted = [];
  if (multicall3) {
    const contract = { address: multicall3, abi: ETH_BALANCE, functionName: 'getEthBalance' };
    wanted.push(['eth', contract]);
  }
  for (const [name, address] of /** @type {const} */ ([
    ['usdg', findAddress('usdg', chainId)],
    ['clzn', findAddress('CluznToken', chainId)],
  ])) {
    if (address) wanted.push([name, { address, abi: BALANCE_OF, functionName: 'balanceOf' }]);
  }
  const answers = await reader.multicall({
    contracts: wanted.map(([, contract]) => ({ ...contract, args: [account] })),
    allowFailure: true,
  });
  const balances = { ...UNKNOWN };
  for (const [i, { status, result }] of answers.entries()) {
    if (status === 'success') balances[wanted[i][0]] = /** @type {bigint} */ (result);
  }
  return balances;
}

/**
 * @param {import('./state.js').Wallet} wallet
 * @param {{ onConfirmed: (listener: () => void) => unknown, read?: typeof readBalances }} options
 */
export function createBalances(wallet, { onConfirmed, read = readBalances }) {
  const store = createStore(UNKNOWN);
  let latest = 0;

  const refresh = async () => {
    const { address } = wallet.get();
    latest += 1;
    const mine = latest;
    if (!address) {
      store.set(UNKNOWN);
      return;
    }
    let balances = UNKNOWN;
    try {
      const { reader } = await wallet.client();
      balances = await read(reader(), address);
    } catch (error) {
      console.warn('The balances could not be read', error);
    }
    // A slow answer for the last account must not overwrite this one.
    if (mine === latest) store.set(balances);
  };

  wallet.subscribe(
    ({ address }) => address,
    () => {
      store.set(UNKNOWN);
      void refresh();
    },
  );
  onConfirmed(refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wallet.get().address) void refresh();
  });
  return { get: store.get, subscribe: store.subscribe, refresh };
}
