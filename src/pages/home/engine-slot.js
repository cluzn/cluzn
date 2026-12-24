import { h, on } from '../../lib/dom.js';
import { warmUp } from './warm-up.js';

/**
 * Keeps one engine in one place. A destroyed engine leaves its canvas unusable, so every start gets a
 * new one. The host has a fixed size of its own, so nothing moves when the canvas arrives.
 *
 * @template {{ destroy(): void }} T
 * @param {HTMLElement} host
 * @param {(canvas: HTMLCanvasElement, rehearsal: boolean) => T | null} create null when this device
 *   cannot run it. In a rehearsal nothing is shown, so whatever takes long can be left out.
 * @param {() => void} [onFail]
 * @param {{ warm?: boolean }} [options] warm: for engines with shaders, see warm-up.js
 */
export function engineSlot(host, create, onFail, { warm = false } = {}) {
  /** @type {T | null} */
  let engine = null;
  let wanted = false;
  /** The canvas that is being prepared. @type {HTMLCanvasElement | null} */
  let preparing = null;

  async function begin() {
    if (engine || preparing) return;
    const canvas = /** @type {HTMLCanvasElement} */ (h('canvas'));
    host.replaceChildren(canvas);
    if (warm) {
      preparing = canvas;
      await warmUp(canvas, (stage) => create(stage, true)).catch((error) =>
        console.warn('A drawing could not be prepared', error),
      );
      if (preparing !== canvas) {
        // Stopped in the meantime, and perhaps started again with another canvas.
        canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
        return;
      }
      preparing = null;
    }
    try {
      engine = create(canvas, false);
    } catch (error) {
      console.warn('A drawing could not start', error);
    }
    if (engine) return;
    wanted = false;
    host.replaceChildren();
    onFail?.();
  }
  function end() {
    preparing = null;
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
