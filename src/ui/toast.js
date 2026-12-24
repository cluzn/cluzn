import './toast.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

const STAY = 7000;

/** @typedef {{ text: string, tone?: 'done' | 'info' | 'bad', action?: Node | null }} ToastProps */

/** @type {HTMLElement | null} */
let region = null;

/** One region for the whole page. Screen readers only announce changes in a region they know. */
function getRegion() {
  if (region?.isConnected) return region;
  region = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite', popover: 'manual' });
  document.body.append(region);
  return region;
}

/** Tells what just happened. It leaves by itself, but waits while someone reads it. @param {ToastProps} initial */
export function toast(initial) {
  let props = { ...initial };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const icon = h('span', { class: 'toast-icon' });
  const body = h('div', { class: 'toast-body' });
  const close = h(
    'button',
    { type: 'button', class: 'toast-close', 'aria-label': 'Dismiss' },
    icons.cross(),
  );
  const element = h('div', { class: 'toast' }, icon, body, close);

  const dismiss = () => {
    clearTimeout(timer);
    element.remove();
    if (region?.childElementCount === 0 && region.matches(':popover-open')) region.hidePopover();
  };
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, STAY);
  };
  const hold = () => clearTimeout(timer);
  close.addEventListener('click', dismiss);
  element.addEventListener('pointerenter', hold);
  element.addEventListener('pointerleave', wait);
  element.addEventListener('focusin', hold);
  element.addEventListener('focusout', wait);

  /** @param {Partial<ToastProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { tone = 'info', text, action } = props;
    element.dataset.tone = tone;
    icon.replaceChildren({ done: icons.check, info: icons.info, bad: icons.bad }[tone]());
    body.replaceChildren(h('p', null, text), action ?? '');
    wait();
  };
  update();

  const home = getRegion();
  home.append(element);
  // Shown again each time, because that puts it above a dialog that was opened in between.
  if ('showPopover' in home) {
    if (home.matches(':popover-open')) home.hidePopover();
    home.showPopover();
  }
  return { element, update, dismiss };
}
