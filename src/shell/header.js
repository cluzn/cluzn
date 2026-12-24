import { $, $$ } from '../lib/dom.js';
import { onScroll } from '../lib/scroll.js';
import { setupModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';

const SOLID_AFTER = 24;
// Small moves are ignored, or the header would flicker under an unsteady finger.
const STEP = 6;
const WIDE = '(min-width: 960px)';

/** @param {HTMLElement} header */
function followScroll(header) {
  let last = window.scrollY;
  const update = () => {
    // Phones report negative values while the page bounces at the top.
    const now = Math.max(0, window.scrollY);
    header.classList.toggle('is-solid', now > SOLID_AFTER);
    if (Math.abs(now - last) < STEP) return;
    const down = now > last && now > header.offsetHeight;
    last = now;
    header.classList.toggle('is-hidden', down && !header.contains(document.activeElement));
  };
  onScroll(update);
  header.addEventListener('focusin', () => header.classList.remove('is-hidden'));
  update();
}

/** @param {HTMLElement} opener @param {HTMLDialogElement} sheet */
function setupMenu(opener, sheet) {
  const modal = setupModal(sheet);
  opener.addEventListener('click', () => {
    modal.open(opener);
    opener.setAttribute('aria-expanded', 'true');
  });
  sheet.addEventListener('close', () => opener.setAttribute('aria-expanded', 'false'));
  sheet.addEventListener('click', (event) => {
    const target = /** @type {Element} */ (event.target);
    // Links too: a link to a place on the same page would otherwise stay covered.
    if (target.closest('a, [data-menu-close]')) modal.close();
  });
  window.matchMedia(WIDE).addEventListener('change', (query) => {
    if (query.matches) modal.close();
  });
}

export function setupHeader() {
  const header = $('.header');
  const opener = $('[data-menu-open]');
  const sheet = $('.menu');
  if (header) followScroll(header);
  if (opener && sheet) setupMenu(opener, /** @type {HTMLDialogElement} */ (sheet));

  for (const button of $$('[data-wallet]')) {
    button.addEventListener('click', () => {
      if (sheet) /** @type {HTMLDialogElement} */ (sheet).close();
      toast({ text: 'Wallets cannot connect yet. Nothing was sent.' });
    });
  }
}
