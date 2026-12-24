import { $$ } from '../../lib/dom.js';

/** Lets marked parts rise once when they come into view. What is already in view stays as it is. */
export function setupReveals() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.classList.remove('is-waiting');
        observer.unobserve(target);
      }
    },
    { rootMargin: '0px 0px -12% 0px' },
  );
  for (const part of $$('[data-reveal]')) {
    if (part.getBoundingClientRect().top < window.innerHeight) continue;
    part.classList.add('is-waiting');
    observer.observe(part);
  }
}
