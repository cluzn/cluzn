import { $, h } from '../../lib/dom.js';
import { engineSlot } from './engine-slot.js';
import { whenNear } from './near.js';

const PICTURE = '/assets/reveal.webp';

export function setupClosing() {
  const section = $('[data-closing]');
  const sheet = $('[data-closing-sheet]');
  if (!section || !sheet) return;
  /** @type {ReturnType<typeof engineSlot> | null} */
  let slot = null;
  let near = false;
  const showPicture = () => {
    sheet.replaceChildren(h('img', { src: PICTURE, alt: '', width: 2400, height: 1350 }));
  };
  whenNear(section, {
    margin: '40%',
    async enter() {
      near = true;
      try {
        const { createTear } = await import('../../engine/tear.js');
        slot ??= engineSlot(
          sheet,
          (canvas) => createTear(canvas, { image: PICTURE, mode: 'split', life: 3.6 }),
          showPicture,
          { warm: true },
        );
        // It may be far away again by the time the code has arrived.
        if (near) slot.start();
      } catch (error) {
        console.warn('The paper could not be loaded', error);
        showPicture();
      }
    },
    leave() {
      near = false;
      slot?.stop();
    },
  });
}
