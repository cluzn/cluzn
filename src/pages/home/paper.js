import { $, $$, on } from '../../lib/dom.js';
import { mountScene } from '../../scenes/mount.js';
import { clamp, scrub } from './scrub.js';

const WIDE_OPEN = 1.25;
const STILL_OPEN = 1;

/** Which of the statements is up. @param {number} progress @param {number} count */
export const statementAt = (progress, count) => clamp(Math.floor(progress * count), 0, count - 1);

export function setupPaper() {
  const section = $('[data-paper]');
  const stage = $('[data-paper-stage]');
  const sheet = $('[data-paper-sheet]');
  const hint = $('[data-paper-hint]');
  const canvas = /** @type {HTMLCanvasElement | null} */ ($('[data-paper-sheet] canvas'));
  if (!section || !stage || !sheet || !hint || !canvas) return;
  const words = $$('.paper-words p', section);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let open = 0;

  const paper = mountScene(
    section,
    canvas,
    async () => {
      const { createTear } = await import('../../engine/tear.js');
      return createTear;
    },
    {
      settings: () => ({ image: '/assets/reveal.webp', mode: /** @type {const} */ ('hole') }),
      warm: true,
      onStart(tear) {
        tear.setOpen(open);
        hint.hidden = reduced.matches;
      },
      onFail() {
        hint.hidden = true;
      },
    },
  );

  on(sheet, 'pointermove', () => hint.classList.add('is-gone'), { once: true });

  /** @type {(() => void) | null} */
  let stop = null;
  const follow = () => {
    stop?.();
    stop = null;
    if (reduced.matches) {
      open = STILL_OPEN;
      paper.engine?.setOpen(open);
      for (const line of words) delete line.dataset.state;
      return;
    }
    const show = (/** @type {number} */ progress) => {
      open = progress * WIDE_OPEN;
      paper.engine?.setOpen(open);
      const now = statementAt(progress, words.length);
      for (const [i, line] of words.entries()) {
        line.dataset.state = i < now ? 'past' : i > now ? 'next' : 'now';
      }
    };
    // Before the section is near, so that nothing moves while someone looks at it.
    show(0);
    stop = scrub(section, stage, show);
  };
  reduced.addEventListener('change', follow);
  follow();
}
