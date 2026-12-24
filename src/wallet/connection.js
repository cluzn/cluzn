// The few things Cluzn does with a wallet, on top of wagmi.
import {
  disconnect,
  getConnection,
  getPublicClient,
  injected,
  reconnect,
  signMessage,
  switchChain,
  watchConnection,
  writeContract,
} from '@wagmi/core';
import { robinhood, robinhoodTestnet } from 'viem/chains';
import { transportFor } from '../chain/transports.js';
import { chain } from '../config/chain.js';

/** @typedef {{ status: 'connected' | 'connecting' | 'disconnected', address: `0x${string}` | null, chainId: number | null, connector: string | null }} Connection */

/** Both networks, ours first. Wallets may be on either one, but only ours gets transactions. */
export const networks = /** @type {[import('viem').Chain, import('viem').Chain]} */ (
  chain.id === robinhood.id ? [robinhood, robinhoodTestnet] : [robinhoodTestnet, robinhood]
);

export const transports = Object.fromEntries(
  networks.map((network) => [network.id, transportFor(network)]),
);

/** @param {import('@wagmi/core').GetConnectionReturnType} connection @returns {Connection} */
function read({ status, address, chainId, connector }) {
  // While wagmi is still asking the wallet, the address is only a memory of the last visit.
  if (status === 'connected') {
    return { status, address, chainId, connector: connector.name };
  }
  const waiting = status === 'connecting' || status === 'reconnecting';
  return {
    status: waiting ? 'connecting' : 'disconnected',
    address: null,
    chainId: null,
    connector: null,
  };
}

/** @param {import('@wagmi/core').Config} config */
export function connectionOf(config) {
  return {
    current: () => read(getConnection(config)),
    /** @param {(connection: Connection) => void} listener */
    watch: (listener) => watchConnection(config, { onChange: (next) => listener(read(next)) }),
    /**
     * Only the wallet that was used last. Asked for all of them, wagmi would also connect one that the
     * visitor allowed long ago and did not choose now.
     */
    async reconnect() {
      const last = await config.storage?.getItem('recentConnectorId');
      const connector =
        config.connectors.find(({ id }) => id === last) ?? (last === 'injected' && injected());
      if (connector) await reconnect(config, { connectors: [connector] });
    },
    /** @returns {Promise<unknown>} */
    disconnect: () => disconnect(config),
    /** Asks the wallet to switch, and to add our network when it does not know it yet. */
    switchNetwork: () => switchChain(config, { chainId: chain.id }),
    /** @param {`0x${string}`} account @param {string} message */
    signMessage: (account, message) => signMessage(config, { account, message }),
    /** Reads our network, whatever network the wallet is on. */
    reader: () =>
      /** @type {import('viem').PublicClient} */ (getPublicClient(config, { chainId: chain.id })),
    /** @param {any} request what simulateContract returned @returns {Promise<`0x${string}`>} */
    write: (request) => writeContract(config, { ...request, chainId: chain.id }),
  };
}
