// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { engineSlot } from '../../src/pages/home/engine-slot.js';
import { setupLoan } from '../../src/pages/home/loan.js';
import { setupStrip } from '../../src/pages/home/strip.js';
import { setupWays } from '../../src/pages/home/ways.js';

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
});

describe('engine slot', () => {
  it('gives every start a new canvas and always destroys the old engine', () => {
    const host = document.createElement('div');
    const destroy = vi.fn();
    /** @type {HTMLCanvasElement[]} */
    const canvases = [];
    const slot = engineSlot(host, (canvas) => {
      canvases.push(canvas);
      return { destroy };
    });
    slot.start();
    slot.start();
    expect(canvases).toHaveLength(1);
    slot.stop();
    slot.start();
    expect(canvases[0]).not.toBe(canvases[1]);
    expect(host.children).toHaveLength(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(slot.engine).toBeNull();
    slot.stop();
  });

  it('hands over to the picture when the device cannot draw', () => {
    const host = document.createElement('div');
    const picture = vi.fn();
    engineSlot(host, () => null, picture).start();
    expect(picture).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(0);
  });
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
});

describe('four ways', () => {
  const chosen = () => $('.ways [aria-selected="true"]').textContent;
  const clock = () => {
    const event = new Event('animationend', { bubbles: true });
    Object.assign(event, { animationName: 'ways-clock' });
    $('.ways [aria-selected="true"]').dispatchEvent(event);
  };

  it('moves on by itself, and round again', () => {
    setupWays();
    const seen = [chosen()];
    for (let i = 0; i < 4; i += 1) {
      clock();
      seen.push(chosen());
    }
    expect(seen).toEqual(['Starter', 'Invite', 'Seat', 'Collateral', 'Starter']);
    expect($('.blade-scene').dataset.way).toBe('starter');
  });

  it('stops for good after a click', () => {
    setupWays();
    /** @type {HTMLElement} */ (document.querySelectorAll('.ways [role="tab"]')[2]).click();
    expect($('.blade-scene').dataset.way).toBe('seat');
    clock();
    expect(chosen()).toBe('Seat');
    expect($('.ways').classList.contains('is-playing')).toBe(false);
  });

  it('never moves by itself with reduced motion', () => {
    screen(true);
    setupWays();
    clock();
    expect(chosen()).toBe('Starter');
  });

  it('says that the terms are set at launch while nothing is deployed', () => {
    setupWays();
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
