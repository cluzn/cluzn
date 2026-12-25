// What the four pages of the app have in common.
import './app.css';
import { connection } from '../../chain/index.js';
import { print } from '../../chain/live.js';
import { $, h } from '../../lib/dom.js';
import { relativeTime } from '../../lib/time.js';
import { button } from '../../ui/button.js';
import { notice } from '../../ui/notice.js';
import { wallet } from '../../wallet/index.js';

/** @typedef {`0x${string}`} Hex */

export const account = () => wallet.get().address;
/** @param {() => void} listener */
export const onAccount = (listener) => wallet.subscribe(({ address }) => address, listener);

/** @param {string | null | undefined} a @param {string | null | undefined} b */
export const sameAccount = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

/**
 * A button for something that needs a wallet. Without one it offers to connect instead.
 *
 * @param {import('../../ui/button.js').ButtonProps} initial
 */
export function walletButton(initial) {
  let props = { ...initial };
  const control = button({
    ...initial,
    onClick(event) {
      if (account()) props.onClick?.(event);
      else void wallet.connect();
    },
  });
  /** @param {Partial<import('../../ui/button.js').ButtonProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { status } = wallet.get();
    if (account()) {
      control.update({ label: props.label, disabled: props.disabled ?? false, busy: null });
    } else {
      const busy = status === 'connecting' ? 'Connecting' : null;
      control.update({ label: 'Connect wallet', disabled: false, busy });
    }
  };
  wallet.subscribe(
    ({ status }) => status,
    () => update(),
  );
  update();
  return { element: control.element, update };
}

/** Says at the top of the page when the numbers below are old. */
export function setupConnectionNotice() {
  const place = h('div', { class: 'app-connection' });
  ($('.content') ?? $('.page-body'))?.prepend(place);
  connection.subscribe(
    (state) => state,
    ({ failing, readAt, old: isOld }) => {
      if (!failing) {
        place.replaceChildren();
        return;
      }
      const old = readAt
        ? `The numbers here are from ${relativeTime(readAt)}.`
        : 'There are no numbers to show yet.';
      place.replaceChildren(
        notice({
          tone: 'warn',
          title: isOld ? 'The network sends old numbers' : 'The network does not answer',
          text: `${old} We keep trying by ourselves.`,
        }).element,
      );
    },
  );
}

/** What is stopped and what is not. @param {string} what for example "New deposits are" @param {string} open */
export const pausedNotice = (what, open) =>
  notice({ tone: 'warn', title: `${what} paused right now`, text: open }).element;

/** @param {bigint} a @param {...bigint} others */
export const least = (a, ...others) => others.reduce((low, next) => (next < low ? next : low), a);

/**
 * Paints a part again without taking the focus away from whoever is in it. Controls that come back
 * after painting carry the same data-key.
 *
 * @param {() => void} paint
 */
export function keepFocus(paint) {
  const key = /** @type {HTMLElement | null} */ (document.activeElement)?.dataset.key;
  paint();
  if (key) $(`[data-key="${key}"]`)?.focus({ preventScroll: true });
}

/** A button that is found again by keepFocus. @param {string} key @param {{ element: HTMLElement }} control */
export function keyed(key, control) {
  control.element.dataset.key = key;
  return control.element;
}

/**
 * Paints a piece of the page only when what it shows is different from the last time.
 *
 * @template T
 * @param {(data: T) => void} paint
 */
export function whenChanged(paint) {
  /** @type {string | null} */
  let last = null;
  return {
    /** @param {T} data */
    show(data) {
      const now = print(data);
      if (now === last) return;
      last = now;
      keepFocus(() => paint(data));
    },
    /** What is on screen was taken away, so the same data has to be painted again. */
    reset() {
      last = null;
    },
  };
}
