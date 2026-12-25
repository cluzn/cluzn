import './docs/docs.css';
import { $, $$ } from '../lib/dom.js';
import { copyButton } from '../ui/copy-button.js';
import { createSearch } from './docs/search.js';
import { fillSlot } from './parts.js';

fillSlot('search', createSearch().element);

for (const block of $$('.code')) {
  const text = $('code', block)?.textContent ?? '';
  $('.code-head', block)?.append(copyButton({ label: 'Copy', text: () => text }).element);
}

// Beside the text the menu is always open. On a phone it would push the text off the screen.
const menu = /** @type {HTMLDetailsElement | null} */ ($('.docs-menu'));
const wide = window.matchMedia('(min-width: 960px)');
const arrange = () => {
  if (menu) menu.open = wide.matches;
};
wide.addEventListener('change', arrange);
arrange();

// Marks the part of the page that is being read.
const links = new Map(
  $$('.docs-parts a').map((link) => [link.getAttribute('href')?.slice(1) ?? '', link]),
);
const titles = $$('.docs-text h2');
/** @type {Set<Element>} */
const passed = new Set();
const observer = new IntersectionObserver(
  (entries) => {
    for (const { target, boundingClientRect, rootBounds } of entries) {
      if (boundingClientRect.top < (rootBounds?.bottom ?? 0)) passed.add(target);
      else passed.delete(target);
    }
    const now = titles.filter((title) => passed.has(title)).at(-1);
    for (const [id, link] of links) {
      if (id === now?.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  },
  { rootMargin: '0px 0px -66% 0px' },
);
for (const title of titles) observer.observe(title);
