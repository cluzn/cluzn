import { h, on } from '../../lib/dom.js';

/**
 * Keeps one engine in one place. A destroyed engine leaves its canvas unusable, so every start gets a
 * new one. The host has a fixed size of its own, so nothing moves when the canvas arrives.
 *
 * @template {{ destroy(): void }} T
 * @param {HTMLElement} host
 * @param {(canvas: HTMLCanvasElement) => T | null} create null when this device cannot run it
 * @param {() => void} [onFail]
 */
export function engineSlot(host, create, onFail) {
  /** @type {T | null} */
  let engine = null;
  let wanted = false;

  function begin() {
    if (engine) return;
    const canvas = /** @type {HTMLCanvasElement} */ (h('canvas'));
    host.replaceChildren(canvas);
    try {
      engine = create(canvas);
    } catch (error) {
      console.warn('A drawing could not start', error);
    }
    if (engine) return;
    wanted = false;
    host.replaceChildren();
    onFail?.();
  }
  function end() {
    engine?.destroy();
    engine = null;
  }
  // The browser may keep the page to show it again after "back". The graphics memory is freed anyway.
  on(window, 'pagehide', end);
  on(window, 'pageshow', (event) => {
    if (event.persisted && wanted) begin();
  });

  return {
    start() {
      wanted = true;
      begin();
    },
    stop() {
      wanted = false;
      end();
      host.replaceChildren();
    },
    get engine() {
      return engine;
    },
  };
}
