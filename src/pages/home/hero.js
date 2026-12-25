import { $ } from '../../lib/dom.js';
import { onPulse } from '../../lib/pulse.js';
import { mountScene } from '../../scenes/mount.js';
import { REACH, fitBetween } from './place.js';

/** Beside the words. @type {import('./place.js').Place} */
const BESIDE = { center: [0.46, -0.06], zoom: 0.86 };
/** On a small laptop the words take a larger part of the screen. @type {import('./place.js').Place} */
const BESIDE_SMALL = { center: [0.52, -0.1], zoom: 0.7 };
const GAP = 12;

export function setupHero() {
  const hero = $('[data-hero]');
  const canvas = /** @type {HTMLCanvasElement | null} */ ($('[data-agents]'));
  const text = $('[data-hero-text]');
  if (!hero || !canvas || !text) return;
  // The same width as in hero.css.
  const narrow = window.matchMedia('(max-width: 899px)');
  const small = window.matchMedia('(max-width: 1199px)');
  /** On phones the agents work under the words. @returns {import('./place.js').Place} */
  const place = () => {
    if (!narrow.matches) return small.matches ? BESIDE_SMALL : BESIDE;
    const height = text.parentElement?.offsetHeight ?? window.innerHeight;
    const from = text.offsetTop + text.offsetHeight + GAP;
    return fitBetween({ height, from, to: height }, REACH.agents, { x: 0.02, most: 0.8 });
  };
  const agents = mountScene(
    hero,
    canvas,
    async () => {
      // The place depends on where the words end, and that is only known in their own typeface.
      const [{ createAgents }] = await Promise.all([
        import('../../scenes/agents.js'),
        document.fonts.ready,
      ]);
      return createAgents;
    },
    { settings: place },
  );
  onPulse(() => agents.engine?.pulse());
}
