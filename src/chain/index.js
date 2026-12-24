// The chain as the pages use it: one client and one watcher for the whole page.
import { createStore } from '../lib/store.js';
import { onConfirmed } from '../wallet/index.js';
import { client } from './client.js';
import { createLive } from './live.js';

export { client };

/** Whether the numbers on screen are up to date. */
export const connection = createStore(
  /** @type {import('./live.js').Pulse} */ ({ failing: false, readAt: null }),
);

export const live = createLive({
  getBlock: () => client.getBlock(),
  onPulse(pulse) {
    const { failing } = connection.get();
    if (failing || pulse.failing) connection.set(pulse);
  },
});
onConfirmed(live.refresh);
