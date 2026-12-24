// The one wallet of the page. Pages and components import it from here.
import { chain } from '../config/chain.js';
import { pulse } from '../lib/pulse.js';
import { createBalances } from './balances.js';
import { loadClient } from './client.js';
import { session } from './session.js';
import { createWallet } from './state.js';
import { CONNECTION, SESSION, TRANSACTIONS, safeStorage } from './storage.js';

export const storage = safeStorage();

export const wallet = createWallet({
  load: loadClient,
  server: session,
  chainId: chain.id,
  storage,
  channel: new BroadcastChannel('cluzn'),
});

const news = new EventTarget();
/** After each confirmed transaction of this visitor. @param {() => void} listener */
export const onConfirmed = (listener) => news.addEventListener('confirmed', listener);
export const announceConfirmed = () => {
  news.dispatchEvent(new Event('confirmed'));
  pulse();
};

export const balances = createBalances(wallet, { onConfirmed });

/** Pages on which a wallet is the point. They load the wallet code before anybody presses. */
const APP_PAGES = /^\/(app|compute|agent|ask|operator)(\/|$)/;

/** Picks up what an earlier page left behind, when the browser has time. */
export function startWallet() {
  const left = [CONNECTION, SESSION, TRANSACTIONS].some((key) => storage.getItem(key) !== null);
  if (!left && !APP_PAGES.test(location.pathname)) return;
  const idle =
    window.requestIdleCallback ?? ((/** @type {() => void} */ run) => setTimeout(run, 200));
  idle(async () => {
    await wallet.resume();
    if (storage.getItem(TRANSACTIONS) === null) return;
    const { watchEarlier } = await import('./transactions.js');
    await watchEarlier();
  });
}
