import { $$ } from '../../lib/dom.js';

/** Marks the section that crosses the middle of the window. The links work without this. */
export function setupProgress() {
  const links = $$('[data-progress] a');
  const targets = new Map(
    links.flatMap((link) => {
      const section = document.getElementById(link.getAttribute('href')?.slice(1) ?? '');
      return section ? [[/** @type {Element} */ (section), link]] : [];
    }),
  );
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.findLast(({ isIntersecting }) => isIntersecting);
      if (!entry) return;
      for (const link of links) link.removeAttribute('aria-current');
      targets.get(entry.target)?.setAttribute('aria-current', 'true');
    },
    { rootMargin: '-50% 0px -50% 0px' },
  );
  for (const section of targets.keys()) observer.observe(section);
}
