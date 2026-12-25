// The wallet window looks for its own card before it is drawn, so it never takes the focus and the Tab key
// stays in the page behind it. Whoever has no mouse could not connect. This does what the window forgot.

/** Frames to wait until the window is drawn. */
const PATIENCE = 60;

const findCard = () =>
  /** @type {HTMLElement | null | undefined} */ (
    document.querySelector('w3m-modal')?.shadowRoot?.querySelector('wui-card')
  );

/** @returns {(isOpen: boolean) => void} call it whenever the window opens or closes */
export function createWindowFocus() {
  /** @type {Element | null} */
  let opener = null;
  /** The parts of the page that cannot be reached meanwhile. @type {Element[]} */
  let behind = [];
  let isOpen = false;

  /** @param {number} left */
  const enter = (left) => {
    if (!isOpen) return;
    const card = findCard();
    if (card) card.focus();
    else if (left > 0) requestAnimationFrame(() => enter(left - 1));
  };

  return (next) => {
    if (next === isOpen) return;
    isOpen = next;
    if (isOpen) {
      opener = document.activeElement;
      behind = [...document.body.children].filter(
        (part) => part.localName !== 'w3m-modal' && !part.hasAttribute('inert'),
      );
      for (const part of behind) part.setAttribute('inert', '');
      enter(PATIENCE);
      return;
    }
    for (const part of behind) part.removeAttribute('inert');
    behind = [];
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  };
}
