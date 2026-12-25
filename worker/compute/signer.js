// Signs startJob and settleJob with the key of the operator, and nothing else. It exists only for test
// networks: on the network with real money every signature comes from a person, on /operator.
import { createWalletClient, fallback, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import compute from '../../abi/CluznCompute.json' with { type: 'json' };
import { getAddress } from '../../src/config/addresses.js';

const TIMEOUT = 15_000;
const CONFIRMED_WITHIN = 60_000;

/** @typedef {{ start: (jobId: bigint) => Promise<void>, settle: (jobId: bigint, minutes: number) => Promise<void> }} Signer */
/** @typedef {{ address: `0x${string}`, abi: import('viem').Abi, functionName: 'startJob' | 'settleJob', args: unknown[] }} Call */

/** @param {(call: Call) => Promise<void>} send simulates, sends and waits. Throws when it did not work. @param {number} chainId @returns {Signer} */
export const signerWith = (send, chainId) => {
  /** @param {Call['functionName']} functionName @param {...unknown} args */
  const call = async (functionName, ...args) =>
    send({
      address: getAddress('CluznCompute', chainId),
      abi: /** @type {import('viem').Abi} */ (compute),
      functionName,
      args,
    });
  return {
    start: (jobId) => call('startJob', jobId),
    settle: (jobId, minutes) => call('settleJob', jobId, minutes),
  };
};

/**
 * Null when this worker must not sign.
 *
 * @param {{ chain: import('viem').Chain, urls: string[], reader: import('viem').PublicClient, key?: string }} options
 * @returns {Signer | null}
 */
export function createSigner({ chain, urls, reader, key }) {
  // Not a setting on purpose. Whoever wants to change this has to change this line.
  if (!chain.testnet || !key) return null;
  const account = privateKeyToAccount(/** @type {`0x${string}`} */ (key));
  const transports = (urls.length > 0 ? urls : [undefined]).map((url) =>
    http(url, { timeout: TIMEOUT, retryCount: 0 }),
  );
  const wallet = createWalletClient({ account, chain, transport: fallback(transports) });
  return signerWith(async (call) => {
    // The simulation asks the contract first. A second settle is refused here, before it costs anything.
    const { request } = await reader.simulateContract({ ...call, account });
    const hash = await wallet.writeContract(request);
    const { status } = await reader.waitForTransactionReceipt({ hash, timeout: CONFIRMED_WITHIN });
    if (status !== 'success') throw new Error(`${call.functionName} was refused`);
  }, chain.id);
}
