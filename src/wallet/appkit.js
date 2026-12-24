// The wallet window of Reown. Its own file, because it is by far the largest part.
import { createAppKit } from '@reown/appkit';
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi';
import { connectionOf, networks, transports } from './connection.js';
import { pickInstalledWallet } from './picker.js';
import { within } from './within.js';

const PATIENCE = 8_000;

/** Wallets only. */
const OFF = {
  email: false,
  /** @type {false} */
  socials: false,
  /** @type {false} */
  swaps: false,
  /** @type {false} */
  onramp: false,
};

/** @returns {import('./client.js').Client} */
export function createAppKitClient() {
  const projectId = import.meta.env.VITE_REOWN_PROJECT_ID;
  if (!projectId) throw new Error('VITE_REOWN_PROJECT_ID is missing');

  const adapter = new WagmiAdapter({ projectId, networks: [...networks], transports });
  const modal = createAppKit({
    adapters: [adapter],
    projectId,
    networks,
    defaultNetwork: networks[0],
    metadata: {
      name: 'Cluzn',
      description: 'Credit and compute for AI agents on Robinhood Chain',
      url: location.origin,
      icons: [`${location.origin}/icon-512.png`],
    },
    features: { ...OFF, analytics: false, history: false, send: false, receive: false, pay: false },
    enableCoinbase: false,
    enableBaseAccount: false,
    enableNetworkSwitch: false,
    // Being on another network is shown by our own button.
    allowUnsupportedChain: true,
    debug: false,
    themeMode: 'dark',
    themeVariables: {
      '--apkt-accent': '#F0BE3C',
      '--apkt-color-mix': '#0D2F20',
      '--apkt-color-mix-strength': 40,
      '--apkt-font-family': "'Inter Tight Variable', 'Helvetica Neue', Arial, sans-serif",
      // The window multiplies this. Its outer corners end up at our 2 px.
      '--apkt-border-radius-master': '0.25px',
      '--apkt-z-index': 1000,
    },
  });
  const { wagmiConfig } = adapter;
  const connection = connectionOf(/** @type {any} */ (wagmiConfig));

  const start = modal.ready().then(async () => {
    // The settings in the Reown dashboard win over the ones above. These stay off in any case.
    modal.updateRemoteFeatures({
      ...OFF,
      activity: false,
      payWithExchange: false,
      payments: false,
    });
    // AppKit only remembers wallets that were chosen in its own window.
    if (connection.current().status === 'disconnected') await connection.reconnect();
  });
  const ready = within(PATIENCE, start).catch((error) => {
    console.warn('The wallet service is slow or cannot be reached', error);
  });

  /** Settles when the window was open and is closed again. */
  const windowClosed = () =>
    new Promise((resolve) => {
      let seen = false;
      const stop = modal.subscribeState(({ open }) => {
        if (open) seen = true;
        else if (seen) {
          stop();
          resolve(undefined);
        }
      });
    });

  return {
    ...connection,
    ready,
    async disconnect() {
      await modal.disconnect('eip155');
      if (connection.current().status !== 'disconnected') await connection.disconnect();
    },
    async open() {
      try {
        await within(PATIENCE, start);
        const closed = windowClosed();
        await within(PATIENCE, modal.open({ view: 'Connect' }));
        await closed;
      } catch (error) {
        console.warn('The wallet window did not open', error);
        await pickInstalledWallet(/** @type {any} */ (wagmiConfig));
      }
    },
  };
}
