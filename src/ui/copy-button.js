import { button } from './button.js';

/** Copies a text that may change. @param {{ label: string, text: () => string }} props */
export function copyButton({ label, text }) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const control = button({ label, size: 36, onClick: copy });
  control.element.setAttribute('aria-live', 'polite');

  async function copy() {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(text());
      control.update({ label: 'Copied' });
    } catch {
      // Browsers refuse this without permission. The text can still be selected by hand.
      control.update({ label: 'Could not copy' });
    }
    timer = setTimeout(() => control.update({ label }), 2000);
  }
  return control;
}
