import { $, h } from '../../lib/dom.js';
import { engineSlot } from './engine-slot.js';
import { frameWatch } from './frame-watch.js';
import { particlesFor, placeEmblem } from './place.js';

const FEW_PARTICLES = 200;
// The first second is spent on compiling and says nothing about the device.
const WARM_UP = 1000;

export function setupHero() {
  const hero = $('[data-hero]');
  const text = $('[data-hero-text]');
  const emblemHost = $('[data-emblem]');
  const voiceHost = $('[data-voice]');
  if (!hero || !text || !emblemHost || !voiceHost) return;
  // The same width as in hero.css.
  const stacked = window.matchMedia('(max-width: 899px)');

  const place = () => {
    const box = hero.getBoundingClientRect();
    // Its parts and not the block itself, which has padding that keeps the emblem's room free.
    const parts = [...text.children].map((part) => part.getBoundingClientRect());
    return placeEmblem({
      width: box.width,
      height: box.height,
      stacked: stacked.matches,
      text: {
        right: Math.max(...parts.map(({ right }) => right)) - box.left,
        bottom: Math.max(...parts.map(({ bottom }) => bottom)) - box.top,
      },
    });
  };
  const showPicture = () => {
    emblemHost.replaceChildren(
      h('img', { src: '/assets/emblem.webp', alt: '', width: 1400, height: 1400 }),
    );
  };

  import('../../engine/voice.js')
    .then(({ createVoice }) => {
      engineSlot(voiceHost, (canvas) => createVoice(canvas, { focus: 0.71 })).start();
    })
    .catch((error) => console.warn('The voice could not be loaded', error));

  import('../../engine/emblem.js')
    .then(({ createEmblem }) => {
      let particles = particlesFor(window.innerWidth);
      const slot = engineSlot(
        emblemHost,
        (canvas, rehearsal) => {
          const { x, y, scale } = place();
          return createEmblem(canvas, {
            particles: rehearsal ? 1 : particles,
            center: [x, y],
            scale,
          });
        },
        showPicture,
        { warm: true },
      );
      slot.start();
      onResize(() => {
        const { x, y, scale } = place();
        slot.engine?.setCenter(x, y, scale);
      });
      if (particles > FEW_PARTICLES) {
        watchSpeed(hero, () => {
          particles = FEW_PARTICLES;
          slot.stop();
          slot.start();
        });
      }
    })
    .catch((error) => {
      console.warn('The emblem could not be loaded', error);
      showPicture();
    });

  /** @param {() => void} [also] */
  function onResize(also) {
    const observer = new ResizeObserver(() => {
      const { left, top, size } = place();
      emblemHost?.style.setProperty('--left', `${left}px`);
      emblemHost?.style.setProperty('--top', `${top}px`);
      emblemHost?.style.setProperty('--size', `${size}px`);
      also?.();
    });
    observer.observe(/** @type {HTMLElement} */ (hero));
    observer.observe(/** @type {HTMLElement} */ (text));
  }
  onResize();
}

/** @param {HTMLElement} hero @param {() => void} onSlow */
function watchSpeed(hero, onSlow) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
  const watch = frameWatch(() => {
    stop();
    onSlow();
  });
  const tick = (/** @type {number} */ now) => {
    frame = requestAnimationFrame(tick);
    watch(now);
  };
  const observer = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry.isIntersecting) frame = requestAnimationFrame(tick);
  });
  setTimeout(() => observer.observe(hero), WARM_UP);
}
