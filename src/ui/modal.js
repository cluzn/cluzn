// What the menu and every dialog share: focus goes in, stays in and comes back.

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The browser makes the page behind inert and closes on Escape. It lets Tab leave for its own
 * toolbar, though, and it forgets where focus was when the opener was not focused itself.
 *
 * @param {HTMLDialogElement} dialog
 */
export function setupModal(dialog) {
  /** @type {Element | null} */
  let opener = null;

  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const stops = [...dialog.querySelectorAll(FOCUSABLE)].filter(
      (stop) => !stop.closest('[hidden]'),
    );
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    const inside = stops.includes(/** @type {Element} */ (document.activeElement));
    if (inside && document.activeElement !== edge) return;
    event.preventDefault();
    /** @type {HTMLElement | undefined} */ (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
  });
  dialog.addEventListener('close', () => {
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    opener = null;
  });

  return {
    /** @param {Element | null} [from] gets the focus back, the focused element by default */
    open(from = document.activeElement) {
      if (dialog.open) return;
      opener = from;
      dialog.showModal();
    },
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
