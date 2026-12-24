// Gives every drawing on the page its canvas and its lifetime: scenes and the torn paper alike. A
// browser only holds a few WebGL contexts, so one place decides which drawings may live.
import { h, on } from '../lib/dom.js';
import { onScroll } from '../lib/scroll.js';
import { warmUp } from './warm-up.js';

const MOST = 2;
/** In screens: how near a section has to be to start, and how far away it may get before it stops. */
const NEAR = 1;
const FAR = 2;
const PICTURE = '/assets/reveal.webp';

/**
 * @typedef {object} Engine
 * @property {() => void} destroy
 * @property {(value: number) => void} [setProgress]
 * @property {(x: number, y: number) => void} [setCenter]
 */
/** @typedef {{ center?: [number, number] }} Settings center can change while a drawing lives */
/** @typedef {{ away(): number, active(): boolean, start(): void, stop(): void, follow(): void }} Entry */

/** @type {Set<Entry>} */
const entries = new Set();
let scrolled = false;

/** How far a section has been scrolled through, 0 when it fills the screen and 1 when it leaves.
 * @param {{ top: number, height: number }} rect @param {number} screen */
export function progressOf({ top, height }, screen) {
  const way = height - screen;
  return way > 0 ? Math.min(Math.max(-top / way, 0), 1) : 0;
}

/**
 * Which drawings live now: the nearest ones, never more than two.
 *
 * @param {{ away: number, active: boolean }[]} list away: distance in screens, 0 when on screen
 * @param {boolean} hasScrolled whoever never scrolls does not have to load what lies below
 * @returns {number[]} indexes into the list
 */
export function chooseLiving(list, hasScrolled) {
  return list
    .map((entry, index) => ({ ...entry, index }))
    .filter(({ away, active }) => away === 0 || (hasScrolled && away <= (active ? FAR : NEAR)))
    .sort((a, b) => a.away - b.away)
    .slice(0, MOST)
    .map(({ index }) => index);
}

const sizeOf = () => `${window.innerWidth}x${window.innerHeight}`;
/** Everything but the centre. @param {object} settings */
const keyOf = (settings) => JSON.stringify({ ...settings, center: undefined });

function arrange() {
  const list = [...entries];
  const living = new Set(
    chooseLiving(
      list.map((entry) => ({ away: entry.away(), active: entry.active() })),
      scrolled,
    ),
  );
  // First make room, then fill it.
  for (const [i, entry] of list.entries()) if (!living.has(i)) entry.stop();
  for (const i of living) {
    list[i].start();
    list[i].follow();
  }
}

function connect() {
  scrolled = window.scrollY > 0;
  onScroll(() => {
    scrolled ||= window.scrollY > 0;
    arrange();
  });
  // The browser may keep the page to show it again after "back". The graphics memory is freed anyway.
  on(window, 'pagehide', () => {
    for (const entry of entries) entry.stop();
  });
  on(window, 'pageshow', (event) => {
    if (event.persisted) arrange();
  });
}

/**
 * @template {Engine} T
 * @template {object} O
 * @param {HTMLElement} section its distance decides, and its scroll position goes to setProgress
 * @param {HTMLCanvasElement} canvas
 * @param {() => Promise<(canvas: HTMLCanvasElement, options: O) => T | null>} loader
 *   imports the drawing. Its create function returns null when this device cannot run it.
 * @param {object} options
 * @param {() => O} options.settings asked again after a resize. When more than the centre changed, the
 *   drawing starts anew.
 * @param {(engine: T) => void} [options.onStart]
 * @param {() => void} [options.onFail] a picture took the place of the canvas
 * @param {boolean} [options.warm] for drawings with shaders of their own, see warm-up.js
 * @returns {{ readonly engine: T | null }}
 */
export function mountScene(section, canvas, loader, { settings, onStart, onFail, warm = false }) {
  /** @type {T | null} */
  let engine = null;
  /** Belongs to one start. A later start or a stop makes it worthless. @type {object | null} */
  let turn = null;
  let used = false;
  let failed = false;
  /** What the living drawing was made with. */
  let key = '';
  let size = '';

  async function begin() {
    const mine = {};
    turn = mine;
    // A canvas whose drawing was destroyed cannot be drawn on again.
    if (used) {
      const fresh = /** @type {HTMLCanvasElement} */ (canvas.cloneNode());
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
    const stage = canvas;
    /** @type {T | null} */
    let made = null;
    try {
      const create = await loader();
      if (turn !== mine) return;
      used = true;
      const chosen = settings();
      key = keyOf(chosen);
      size = sizeOf();
      if (warm) {
        await warmUp(stage, (other) => create(other, chosen)).catch((error) =>
          console.warn('A drawing could not be prepared', error),
        );
        if (turn !== mine) {
          stage.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
          return;
        }
      }
      made = create(stage, chosen);
    } catch (error) {
      if (turn !== mine) return;
      console.warn('A drawing could not start', error);
    }
    turn = null;
    engine = made;
    if (made) {
      entry.follow();
      onStart?.(made);
      return;
    }
    failed = true;
    const label = stage.getAttribute('aria-label') ?? '';
    stage.replaceWith(
      h('img', { class: 'scene-picture', src: PICTURE, alt: label, width: 1920, height: 1080 }),
    );
    onFail?.();
  }

  function resize() {
    if (!engine || size === sizeOf()) return;
    size = sizeOf();
    const wanted = settings();
    if (keyOf(wanted) !== key) entry.stop();
    else {
      const { center } = /** @type {Settings} */ (wanted);
      if (center) engine.setCenter?.(...center);
    }
  }

  /** @type {Entry} */
  const entry = {
    away() {
      const { top, bottom } = section.getBoundingClientRect();
      const screen = window.innerHeight;
      return failed ? Infinity : Math.max(top - screen, -bottom, 0) / screen;
    },
    active: () => Boolean(engine || turn),
    start() {
      resize();
      if (!engine && !turn && !failed) begin();
    },
    stop() {
      turn = null;
      engine?.destroy();
      engine = null;
    },
    follow() {
      engine?.setProgress?.(progressOf(section.getBoundingClientRect(), window.innerHeight));
    },
  };
  if (entries.size === 0) connect();
  entries.add(entry);
  arrange();
  return {
    get engine() {
      return engine;
    },
  };
}
