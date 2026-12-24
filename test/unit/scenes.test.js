// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onPulse } from '../../src/lib/pulse.js';
import { txSteps } from '../../src/ui/tx-steps.js';

const warm = vi.hoisted(() => ({ up: vi.fn(async () => {}) }));
vi.mock('../../src/scenes/warm-up.js', () => ({ warmUp: warm.up }));

/** @type {typeof import('../../src/scenes/mount.js')} */
let mount;
const SCREEN = 800;

beforeEach(async () => {
  vi.resetModules();
  mount = await import('../../src/scenes/mount.js');
  document.body.replaceChildren();
  vi.stubGlobal('innerHeight', SCREEN);
  vi.stubGlobal('innerWidth', 1200);
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('requestAnimationFrame', (/** @type {FrameRequestCallback} */ run) => {
    run(0);
    return 0;
  });
});
afterEach(() => {
  // Tells every drawing of this test to go, and so stops it from following the next one.
  window.dispatchEvent(new Event('pagehide'));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @param {number} y */
async function scrollTo(y) {
  vi.stubGlobal('scrollY', y);
  window.dispatchEvent(new Event('scroll'));
  await settle();
}

/** A section with a drawing that remembers its life. @param {number} top @param {number} height */
function part(top, height, options = {}) {
  const section = document.createElement('section');
  section.getBoundingClientRect = () =>
    /** @type {DOMRect} */ ({
      top: top - window.scrollY,
      bottom: top + height - window.scrollY,
      height,
    });
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', 'A drawing');
  section.append(canvas);
  document.body.append(section);
  const engine = { destroy: vi.fn(), setProgress: vi.fn(), setCenter: vi.fn() };
  /** @type {HTMLCanvasElement[]} */
  const canvases = [];
  const create = vi.fn(
    (/** @type {HTMLCanvasElement} */ stage, /** @type {object} */ _settings) => {
      canvases.push(stage);
      return /** @type {typeof engine | null} */ (engine);
    },
  );
  const mounted = mount.mountScene(section, canvas, async () => create, {
    settings: () => ({}),
    ...options,
  });
  return { section, engine, create, canvases, mounted };
}

describe('which drawings live', () => {
  it('never lets more than two live, and prefers the nearest', () => {
    const list = [0.9, 0, 0.4, 0.2].map((away) => ({ away, active: true }));
    expect(mount.chooseLiving(list, true)).toEqual([1, 3]);
  });

  it('starts within one screen and lets go after two', () => {
    const at = (/** @type {number} */ away, /** @type {boolean} */ active) =>
      mount.chooseLiving([{ away, active }], true).length;
    expect([at(1, false), at(1.1, false), at(1.9, true), at(2.1, true)]).toEqual([1, 0, 1, 0]);
  });

  it('loads only what is on screen before the first scroll', () => {
    const list = [0, 0.3].map((away) => ({ away, active: false }));
    expect(mount.chooseLiving(list, false)).toEqual([0]);
  });
});

it('measures how far a section was scrolled through', () => {
  const at = (/** @type {number} */ top) => mount.progressOf({ top, height: 2000 }, SCREEN);
  expect([at(300), at(0), at(-600), at(-1200), at(-1900)]).toEqual([0, 0, 0.5, 1, 1]);
  expect(mount.progressOf({ top: -50, height: 800 }, SCREEN)).toBe(0);
});

describe('life of a drawing', () => {
  it('keeps two alive on the way through a long page, each start on a new canvas', async () => {
    const parts = [0, 1600, 3200, 4800].map((top) => part(top, 1600));
    await settle();
    for (const y of [0, 800, 1600, 2400, 3200, 4000, 4800, 2400, 0]) {
      await scrollTo(y);
      expect(parts.filter(({ mounted }) => mounted.engine).length).toBeLessThanOrEqual(2);
      const seen = parts[Math.min(Math.floor(y / 1600), 3)];
      expect(seen.mounted.engine).not.toBeNull();
    }
    const [first] = parts;
    expect(first.create).toHaveBeenCalledTimes(2);
    expect(first.engine.destroy).toHaveBeenCalledTimes(1);
    expect(new Set(first.canvases).size).toBe(2);
    expect(first.section.children).toHaveLength(1);
    expect(first.canvases[1].getAttribute('aria-label')).toBe('A drawing');
  });

  it('passes the scroll position on', async () => {
    const { engine } = part(0, 1600);
    await settle();
    expect(engine.setProgress).toHaveBeenLastCalledWith(0);
    await scrollTo(400);
    expect(engine.setProgress).toHaveBeenLastCalledWith(0.5);
  });

  it('drops a start that is no longer wanted', async () => {
    const { create, mounted } = part(0, 1600);
    window.dispatchEvent(new Event('pagehide'));
    await settle();
    expect(create).not.toHaveBeenCalled();
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await settle();
    expect(create).toHaveBeenCalledTimes(1);
    expect(mounted.engine).not.toBeNull();
  });

  it('moves with the window, and starts anew only when more than the place changed', async () => {
    let place = { center: [0, 0], zoom: 1 };
    const { engine, create } = part(0, 1600, { settings: () => place });
    await settle();
    place = { center: [0.2, 0.1], zoom: 1 };
    vi.stubGlobal('innerWidth', 1000);
    window.dispatchEvent(new Event('resize'));
    await settle();
    expect(engine.setCenter).toHaveBeenCalledWith(0.2, 0.1);
    expect(create).toHaveBeenCalledTimes(1);
    place = { center: [0, 0], zoom: 0.8 };
    vi.stubGlobal('innerWidth', 390);
    window.dispatchEvent(new Event('resize'));
    await settle();
    expect(engine.destroy).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('shows the picture where nothing can be drawn, and does not try again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFail = vi.fn();
    for (const make of [
      () => null,
      () => {
        throw new Error('broken');
      },
    ]) {
      const { create, section, mounted } = part(0, 1600, { onFail });
      create.mockImplementation(make);
      await settle();
      const picture = section.querySelector('img');
      expect(picture?.getAttribute('src')).toBe('/assets/reveal.webp');
      expect(picture?.alt).toBe('A drawing');
      expect(section.querySelector('canvas')).toBeNull();
      expect(mounted.engine).toBeNull();
      await scrollTo(10);
      expect(create).toHaveBeenCalledTimes(1);
      section.remove();
    }
    expect(onFail).toHaveBeenCalledTimes(2);
  });

  it('starts even when the preparation fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    warm.up.mockRejectedValueOnce(new Error('no rehearsal'));
    const { mounted } = part(0, 1600, { warm: true });
    await settle();
    await settle();
    expect(mounted.engine).not.toBeNull();
  });
});

it('sends one flash when a transaction was confirmed', () => {
  const flash = vi.fn();
  onPulse(flash);
  const steps = (/** @type {('waiting' | 'active' | 'confirmed' | 'failed')[]} */ ...states) => ({
    steps: states.map((state) => ({ label: 'Step', state })),
  });
  const list = txSteps(steps('confirmed', 'active'));
  expect(flash).not.toHaveBeenCalled();
  list.update(steps('confirmed', 'confirmed'));
  list.update(steps('confirmed', 'confirmed'));
  expect(flash).toHaveBeenCalledTimes(1);
  list.update(steps('confirmed', 'failed'));
  expect(flash).toHaveBeenCalledTimes(1);
});
