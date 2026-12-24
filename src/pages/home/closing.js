import { $ } from '../../lib/dom.js';
import { mountScene } from '../../scenes/mount.js';

export function setupClosing() {
  const section = $('[data-closing]');
  const canvas = /** @type {HTMLCanvasElement | null} */ ($('[data-closing-sheet] canvas'));
  if (!section || !canvas) return;
  mountScene(
    section,
    canvas,
    async () => {
      const { createTear } = await import('../../engine/tear.js');
      return createTear;
    },
    {
      settings: () => ({
        image: '/assets/reveal.webp',
        mode: /** @type {const} */ ('split'),
        life: 3.6,
      }),
      warm: true,
    },
  );
}
