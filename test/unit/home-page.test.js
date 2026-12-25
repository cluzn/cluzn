// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onPulse } from '../../src/lib/pulse.js';
import { setupLoan } from '../../src/pages/home/loan.js';
import { setupStrip } from '../../src/pages/home/strip.js';

/** Stands in for the scene: remembers what it was asked and lets a test light a station. */
const scene = vi.hoisted(() => ({
  setFocus: vi.fn(),
  setProgress: vi.fn(),
  destroy: vi.fn(),
  /** @type {(anchors: { x: number, y: number, on: number }[]) => void} */
  light: () => {},
}));
vi.mock('../../src/scenes/network.js', () => ({
  createNetwork: (/** @type {unknown} */ _canvas, /** @type {any} */ { onAnchors }) => {
    scene.light = onAnchors;
    return scene;
  },
}));

const html = readFileSync('src/pages/index.html', 'utf8');
const $ = (/** @type {string} */ selector) =>
  /** @type {HTMLElement} */ (document.querySelector(selector));

/** @param {boolean} reduced @param {boolean} wide */
const screen = (reduced, wide = true) =>
  vi.stubGlobal('matchMedia', (/** @type {string} */ query) => ({
    matches: query.includes('no-preference') ? !reduced && wide : reduced,
    addEventListener() {},
  }));

beforeEach(() => {
  document.body.innerHTML = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  screen(false);
  Object.defineProperty(document, 'fonts', { value: { ready: true }, configurable: true });
  scene.setFocus.mockClear();
});

describe('live strip', () => {
  const answer = (/** @type {unknown} */ body, status = 200) =>
    vi.stubGlobal('fetch', async () =>
      Response.json(body, { status, headers: { 'content-type': 'application/json' } }),
    );

  it('stands still and says so while there is nothing to show', async () => {
    for (const [body, status] of [
      [{ events: [] }, 200],
      [{ error: { code: 'not_found', message: 'No such address' } }, 404],
    ]) {
      answer(body, Number(status));
      await setupStrip();
      expect($('.strip').textContent?.trim()).toBe('No loans yet. The first one will appear here.');
      expect($('.strip-track')).toBeNull();
    }
  });

  it('does not claim that there are no loans when it could not ask', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    answer({ error: { code: 'internal', message: 'Broken' } }, 500);
    await setupStrip();
    expect($('.strip').textContent).toBe('The latest events could not be loaded.');
  });

  it('links each event to its transaction', async () => {
    const txHash = `0x${'cd'.repeat(32)}`;
    answer({ events: [{ kind: 'gpu_bought', txHash, minutes: 120 }] });
    await setupStrip();
    const link = /** @type {HTMLAnchorElement} */ ($('.strip a'));
    expect(link.textContent).toBe('2 GPU hours bought');
    expect(link.href).toContain(txHash);
  });

  it('does not keep asking before the contracts are deployed', async () => {
    vi.useFakeTimers();
    const ask = vi.fn(async () => Response.json({ deployed: false, events: [] }));
    vi.stubGlobal('fetch', ask);
    await setupStrip();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect($('.strip').textContent?.trim()).toBe('No loans yet. The first one will appear here.');
    vi.useRealTimers();
  });

  it('asks again, and sends one flash for each new event', async () => {
    vi.useFakeTimers();
    const flash = vi.fn();
    onPulse(flash);
    const event = (/** @type {string} */ byte) => ({
      kind: 'gpu_bought',
      txHash: `0x${byte.repeat(32)}`,
      minutes: 60,
    });
    answer({ events: [event('aa')] });
    await setupStrip();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(flash).not.toHaveBeenCalled();
    answer({ events: [event('cc'), event('bb'), event('aa')] });
    await vi.advanceTimersByTimeAsync(32_000);
    expect(flash).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('.strip-list:not([inert]) a')).toHaveLength(3);
    vi.useRealTimers();
  });
});

describe('four ways', () => {
  // It brings the 3D library along. Loading that is slow on a busy computer, and is not what is tested.
  beforeAll(async () => {
    await import('../../src/pages/home/ways.js');
  }, 60_000);

  /** Drawings of earlier tests would count as living, so every test gets its own page. */
  const start = async () => {
    vi.resetModules();
    const { setupWays } = await import('../../src/pages/home/ways.js');
    setupWays();
  };
  const buttons = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.station')]);
  const chosen = () => $('.station[aria-pressed="true"]').textContent;
  const open = () => $('.ways article.is-open').dataset.way;
  /** @param {number} index */
  const light = (index) =>
    scene.light([0, 1, 2, 3].map((i) => ({ x: i * 100, y: 50, on: i === index ? 1 : 0.1 })));
  const ready = async () => {
    await start();
    await vi.waitFor(() => expect(scene.setFocus).toHaveBeenCalledWith(null));
    scene.setFocus.mockClear();
  };

  it('finds the brightest station', async () => {
    const { brightest } = await import('../../src/pages/home/ways.js');
    expect(brightest([0.2, 0.9, 1, 0].map((on) => ({ x: 0, y: 0, on })))).toBe(2);
  });

  it('puts the names at their stations and follows the scene', async () => {
    await ready();
    expect(buttons().map((button) => button.textContent)).toEqual([
      'Starter',
      'Invite',
      'Seat',
      'Collateral',
    ]);
    for (const [i, name] of ['starter', 'invite', 'seat', 'collateral'].entries()) {
      light(i);
      expect(open()).toBe(name);
      expect(document.querySelectorAll('.station[aria-pressed="true"]')).toHaveLength(1);
    }
    expect(buttons()[2].style.transform).toBe('translate(200px, 50px)');
  });

  it('holds a choice for seven quiet seconds, then walks on', async () => {
    await ready();
    vi.useFakeTimers();
    buttons()[2].click();
    expect(scene.setFocus).toHaveBeenLastCalledWith(2);
    light(0);
    expect(chosen()).toBe('Seat');
    vi.advanceTimersByTime(6000);
    $('.ways').dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(6000);
    expect(scene.setFocus).toHaveBeenLastCalledWith(2);
    vi.advanceTimersByTime(1000);
    expect(scene.setFocus).toHaveBeenLastCalledWith(null);
    light(0);
    expect(chosen()).toBe('Starter');
    vi.useRealTimers();
  });

  it('can be used with the arrow keys', async () => {
    await ready();
    buttons()[0].focus();
    const press = (/** @type {string} */ key) =>
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('ArrowRight');
    expect(document.activeElement).toBe(buttons()[1]);
    expect(scene.setFocus).toHaveBeenLastCalledWith(1);
    press('ArrowLeft');
    press('ArrowLeft');
    expect(open()).toBe('collateral');
  });

  it('keeps the choice with reduced motion', async () => {
    screen(true);
    await ready();
    vi.useFakeTimers();
    buttons()[1].click();
    vi.advanceTimersByTime(20_000);
    expect(scene.setFocus).toHaveBeenLastCalledWith(1);
    vi.useRealTimers();
  });

  it('says that the terms are set at launch while nothing is deployed', async () => {
    await start();
    for (const fact of document.querySelectorAll('[data-fact]')) {
      expect(fact.textContent).toBe('Set at launch');
    }
  });
});

describe('how a loan moves', () => {
  it('shows one step at a time when pinned', () => {
    setupLoan();
    expect(document.querySelectorAll('.loan-steps [data-state="now"]')).toHaveLength(1);
  });

  it('shows every step and a finished loan when not pinned', () => {
    screen(true);
    setupLoan();
    expect(document.querySelectorAll('.loan-steps > li[data-state]')).toHaveLength(0);
    expect(document.querySelectorAll('.loan-map [data-state="missed"]')).toHaveLength(0);
    expect(document.querySelectorAll('.loan-map [data-state="done"]').length).toBeGreaterThan(50);
  });
});
