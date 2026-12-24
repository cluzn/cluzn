import { $, $$, h, on } from '../../lib/dom.js';
import { engineSlot } from './engine-slot.js';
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
  if (!section || !stage || !sheet || !hint) return;
  const words = $$('.paper-words p', section);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let open = 0;

  const showPicture = () => {
    hint.hidden = true;
    sheet.replaceChildren(
      h('img', { src: '/assets/reveal.webp', alt: '', width: 2400, height: 1350 }),
    );
  };

  /** @type {ReturnType<typeof engineSlot<{ destroy(): void, setOpen(value: number): void }>> | null} */
  let slot = null;
  let loading = false;
  async function load() {
    loading = true;
    try {
      const { createTear } = await import('../../engine/tear.js');
      slot = engineSlot(
        /** @type {HTMLElement} */ (sheet),
        (canvas) => {
          const tear = createTear(canvas, { image: '/assets/reveal.webp', mode: 'hole' });
          tear?.setOpen(open);
          return tear;
        },
        showPicture,
        { warm: true },
      );
      if (hint) hint.hidden = reduced.matches;
      slot.start();
    } catch (error) {
      console.warn('The paper could not be loaded', error);
      showPicture();
    }
  }
  // Ready a little before it is seen, and gone when it is far away: a page may only hold a few of these.
  const near = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        if (slot) slot.start();
        else if (!loading) load();
      } else slot?.stop();
    },
    { rootMargin: '60% 0px' },
  );
  // It lies below the first screen. Whoever never scrolls does not have to load it.
  if (window.scrollY > 0) near.observe(section);
  else on(window, 'scroll', () => near.observe(section), { once: true, passive: true });

  on(sheet, 'pointermove', () => hint.classList.add('is-gone'), { once: true });

  /** @type {(() => void) | null} */
  let stop = null;
  const follow = () => {
    stop?.();
    stop = null;
    if (reduced.matches) {
      open = STILL_OPEN;
      slot?.engine?.setOpen(open);
      for (const line of words) delete line.dataset.state;
      return;
    }
    const show = (/** @type {number} */ progress) => {
      open = progress * WIDE_OPEN;
      slot?.engine?.setOpen(open);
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
