// What is left when the wallet window of Reown cannot be loaded: wallets installed in this browser.
import { createConfig } from '@wagmi/core';
import { connectionOf, networks, transports } from './connection.js';
import { pickInstalledWallet } from './picker.js';

/** @returns {import('./client.js').Client} */
export function createInstalledClient() {
  // wagmi finds every wallet that announces itself (EIP-6963).
  const config = createConfig({ chains: networks, transports });
  const connection = connectionOf(config);
  return {
    ...connection,
    ready: connection.reconnect(),
    open: () => pickInstalledWallet(config),
  };
}
