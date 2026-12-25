import { $, $$, h } from '../../lib/dom.js';
import { mountScene } from '../../scenes/mount.js';
import { nextIndex } from '../../ui/roving.js';
import { readFacts } from './facts.js';
import { fitBetween, networkReach } from './place.js';

/** So long a chosen station stays, counted from the last touch, before the scene walks on. */
const HOLD = 7000;

/** @typedef {{ x: number, y: number, on: number }} Anchor */

/** The station that is lit the most. @param {Anchor[]} anchors */
export const brightest = (anchors) =>
  anchors.reduce((best, { on }, i) => (on > anchors[best].on ? i : best), 0);

export function setupWays() {
  const section = $('[data-ways]');
  const canvas = /** @type {HTMLCanvasElement | null} */ ($('[data-network]'));
  const stations = $('[data-ways-stations]');
  const panel = $('[data-ways-panel]');
  const head = $('[data-ways-head]');
  if (!section || !canvas || !stations || !panel || !head) return;
  const articles = $$('[data-way]', panel);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  let now = -1;
  let held = false;
  let timer = 0;

  const buttons = articles.map((article, i) =>
    h('button', { type: 'button', class: 'station', onClick: () => choose(i) }, [
      h('span', null, article.dataset.label),
    ]),
  );
  stations.replaceChildren(...buttons);

  /** @param {number} index */
  function show(index) {
    if (index === now) return;
    now = index;
    for (const [i, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(i === now));
      articles[i].classList.toggle('is-open', i === now);
      articles[i].inert = i !== now;
    }
  }
  /** @param {number} index */
  function choose(index) {
    held = true;
    // Read out only what someone asked for, not every step of the walk.
    panel?.setAttribute('aria-live', 'polite');
    show(index);
    network.engine?.setFocus(index);
    if (reduced.matches) redraw();
    wait();
  }
  /** With reduced motion there is no next frame. The scene draws again when its size changes. */
  function redraw() {
    const stage = $('[data-network]');
    if (stage) stage.style.height = stage.style.height ? '' : 'calc(100% - 1px)';
  }
  function wait() {
    // With reduced motion nothing walks on by itself, so the choice stays.
    if (!held || reduced.matches) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      held = false;
      panel?.setAttribute('aria-live', 'off');
      network.engine?.setFocus(null);
    }, HOLD);
  }
  for (const input of ['pointermove', 'pointerdown', 'keydown', 'focusin']) {
    section.addEventListener(input, wait, { passive: true });
  }
  stations.addEventListener('keydown', (event) => {
    const from = buttons.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const next = nextIndex(event.key, from, buttons.length);
    if (from < 0 || next === null) return;
    event.preventDefault();
    buttons[next].focus({ preventScroll: true });
    choose(next);
  });

  /** Called by the scene on every frame. @param {Anchor[]} anchors */
  const onAnchors = (anchors) => {
    section.classList.add('is-wired');
    for (const [i, { x, y }] of anchors.entries()) {
      buttons[i].style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    if (!held) show(brightest(anchors));
  };
  /** Between the title and the text at the bottom. */
  const place = () => {
    const { offsetWidth: width, offsetHeight: height } = /** @type {HTMLElement} */ (
      panel.parentElement
    );
    const room = { height, from: head.offsetTop + head.offsetHeight, to: panel.offsetTop };
    return fitBetween(room, networkReach(width / height), { most: 0.8 });
  };
  const network = mountScene(
    section,
    canvas,
    async () => {
      const { createNetwork } = await import('../../scenes/network.js');
      await document.fonts.ready;
      return (stage, place) =>
        createNetwork(stage, {
          ...place,
          // While the scene is being prepared it stands nowhere, and has nothing to say.
          onAnchors: (/** @type {Anchor[]} */ anchors) => stage.isConnected && onAnchors(anchors),
        });
    },
    {
      settings: place,
      onStart: (engine) => engine.setFocus(held ? now : null),
      onFail() {
        section.classList.remove('is-wired');
        section.classList.add('is-row');
        for (const button of buttons) button.style.transform = '';
      },
    },
  );
  show(0);
  for (const article of articles) fillFacts(article);
}

/** @param {HTMLElement} article */
async function fillFacts(article) {
  try {
    const facts = await readFacts(article.dataset.way ?? '');
    if (!facts) return;
    for (const place of $$('[data-fact]', article)) {
      place.textContent = facts[/** @type {keyof typeof facts} */ (place.dataset.fact)];
    }
  } catch (error) {
    console.warn('The terms could not be read from the chain', error);
    for (const place of $$('[data-fact]', article)) place.textContent = 'Could not be read';
  }
}
