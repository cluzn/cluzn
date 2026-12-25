// The wallet window of Reown. Its own file, because it is by far the largest part.
import { createAppKit } from '@reown/appkit';
import { PACKAGE_VERSION as VERSION } from '@reown/appkit/constants';
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi';
import { connectionOf, networks, transports } from './connection.js';
import { pickInstalledWallet } from './picker.js';
import { createWindowFocus } from './window-focus.js';
import { within } from './within.js';

const PATIENCE = 8_000;
const SERVICE = 'https://api.web3modal.org/appkit/v1/config';

/** The ways in the window that need the relay, for a code or a link to a phone wallet. */
const BY_RELAY = new Set(['qrcode', 'mobile', 'desktop', 'web']);
/** A code can be shown again for a while. Then no new one is announced. */
const CODE_LASTS = 4 * 60_000;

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

/**
 * Without its service the window opens half empty, or waits for a long time. So this is asked first.
 *
 * @param {string} projectId
 */
async function isServiceThere(projectId) {
  try {
    // The service wants to know which version is asking.
    const query = new URLSearchParams({ projectId, st: 'appkit', sv: `html-wagmi-${VERSION}` });
    const { ok } = await fetch(`${SERVICE}?${query}`, { signal: AbortSignal.timeout(4_000) });
    return ok;
  } catch (error) {
    console.warn('The wallet service cannot be reached', error);
    return false;
  }
}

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
  const moveFocus = createWindowFocus();
  modal.subscribeState(({ open }) => moveFocus(open));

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
  const prepared = within(PATIENCE, start);
  const ready = prepared.catch((error) => {
    console.warn('The wallet service is slow or cannot be reached', error);
  });

  let codeAt = -Infinity;
  void start.then(async () => {
    const provider = await modal.getUniversalProvider();
    provider?.on('display_uri', () => {
      codeAt = Date.now();
    });
  });

  /**
   * Settles when the window is closed again. Without the relay Reown would show an empty code for
   * ever, so then this closes the window.
   *
   * @returns {Promise<{ relay: boolean }>}
   */
  const windowClosed = () =>
    new Promise((resolve) => {
      let seen = false;
      let relay = true;
      /** @type {ReturnType<typeof setTimeout>} */
      let timer;
      const stopEvents = modal.subscribeEvents(({ data }) => {
        if (data.event !== 'SELECT_WALLET' || !BY_RELAY.has(data.properties.platform)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (Date.now() - codeAt < CODE_LASTS) return;
          relay = false;
          void modal.close();
        }, PATIENCE);
      });
      const stopState = modal.subscribeState(({ open }) => {
        if (open) seen = true;
        if (open || !seen) return;
        clearTimeout(timer);
        stopEvents();
        stopState();
        resolve({ relay });
      });
    });

  const pickInstalled = () => pickInstalledWallet(/** @type {any} */ (wagmiConfig));

  return {
    ...connection,
    ready,
    async disconnect() {
      await modal.disconnect('eip155');
      if (connection.current().status !== 'disconnected') await connection.disconnect();
    },
    async open() {
      try {
        const [there] = await Promise.all([isServiceThere(projectId), prepared]);
        if (!there) {
          await pickInstalled();
          return;
        }
        const closed = windowClosed();
        await within(PATIENCE, modal.open({ view: 'Connect' }));
        const { relay } = await closed;
        if (!relay) await pickInstalled();
      } catch (error) {
        console.warn('The wallet window did not open', error);
        await pickInstalled();
      }
    },
  };
}
