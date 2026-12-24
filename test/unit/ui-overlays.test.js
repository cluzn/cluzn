// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from '../../src/lib/dom.js';
import { dialog } from '../../src/ui/dialog.js';
import { toast } from '../../src/ui/toast.js';
import { tooltip } from '../../src/ui/tooltip.js';

beforeAll(() => {
  // The test page has <dialog> but not its modal methods. These do the part the code relies on, and
  // leave out the focus handling of browsers, so that only our own can make the tests pass.
  Object.assign(HTMLDialogElement.prototype, {
    /** @this {HTMLDialogElement} */
    showModal() {
      this.setAttribute('open', '');
    },
    /** @this {HTMLDialogElement} */
    close() {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    },
  });
});
afterEach(() => document.body.replaceChildren());

/** @param {string} key @param {boolean} [shiftKey] */
const press = (key, shiftKey = false) =>
  document.activeElement?.dispatchEvent(
    new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
  );

describe('dialog', () => {
  function setup() {
    const opener = h('button', null, 'Open');
    document.body.append(h('button', null, 'Other'), opener);
    const onClose = vi.fn();
    const last = h('button', null, 'Last');
    const box = dialog({
      title: 'Withdraw',
      content: h('input'),
      actions: [last],
      onClose,
    });
    const first = /** @type {HTMLElement} */ (box.element.querySelector('input'));
    const close = /** @type {HTMLElement} */ (box.element.querySelector('.dialog-close'));
    return { opener, box, first, close, onClose };
  }

  it('gives focus back to what opened it, however it is closed', () => {
    const { opener, box, first, close, onClose } = setup();
    const ways = [box.close, () => close.click(), () => box.element.close()];
    for (const leave of ways) {
      opener.focus();
      box.open();
      first.focus();
      leave();
      expect(document.activeElement).toBe(opener);
    }
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('survives an opener that is gone', () => {
    const { opener, box } = setup();
    opener.focus();
    box.open();
    opener.remove();
    expect(() => box.close()).not.toThrow();
  });

  it('keeps Tab inside, in both directions', () => {
    const { opener, box, first, close } = setup();
    opener.focus();
    box.open();
    close.focus();
    press('Tab');
    expect(document.activeElement).toBe(first);
    press('Tab', true);
    expect(document.activeElement).toBe(close);
  });

  it('closes on the backdrop and not on its content', () => {
    const { box, first } = setup();
    box.open();
    first.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(box.element.open).toBe(true);
    box.element.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(box.element.open).toBe(false);
  });

  it('is named by its title', () => {
    const { box } = setup();
    box.open();
    const id = box.element.getAttribute('aria-labelledby') ?? '';
    expect(document.getElementById(id)?.textContent).toBe('Withdraw');
  });
});

describe('tooltip', () => {
  it('opens on focus and on click, and closes on blur, Escape and a press elsewhere', () => {
    const { element } = tooltip({ label: 'Utilisation', text: 'The part that is lent out.' });
    document.body.append(element);
    const word = /** @type {HTMLElement} */ (element.querySelector('button'));
    const tip = /** @type {HTMLElement} */ (element.querySelector('[role=tooltip]'));
    expect(word.getAttribute('aria-describedby')).toBe(tip.id);
    expect(tip.hidden).toBe(true);

    word.focus();
    expect(tip.hidden).toBe(false);
    // A tap focuses and then clicks. The click must not close it again.
    word.click();
    expect(tip.hidden).toBe(false);
    press('Escape');
    expect(tip.hidden).toBe(true);
    word.click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(tip.hidden).toBe(true);
    word.click();
    word.blur();
    expect(tip.hidden).toBe(true);
  });
});

describe('toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('appears in one live region and leaves by itself, but not while it is being read', () => {
    const first = toast({ text: 'Lent 50.00 USDG', tone: 'done' });
    const second = toast({ text: 'Sent' });
    const regions = document.querySelectorAll('[aria-live=polite]');
    expect(regions).toHaveLength(1);
    expect(regions[0].children).toHaveLength(2);

    first.element.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60_000);
    expect(first.element.isConnected).toBe(true);
    expect(second.element.isConnected).toBe(false);
    first.element.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(60_000);
    expect(first.element.isConnected).toBe(false);
  });
});
