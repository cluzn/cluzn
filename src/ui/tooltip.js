import './tooltip.css';
import { h } from '../lib/dom.js';
import { nextId } from './id.js';

const GAP = 8;

/** @typedef {{ label: string, text: string }} TooltipProps */

/**
 * A word that explains itself on hover, on focus and on tap.
 *
 * @param {TooltipProps} initial
 */
export function tooltip(initial) {
  let props = { ...initial };
  const id = nextId('tip');
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let leaving;
  const trigger = h('button', { type: 'button', class: 'tooltip-word', 'aria-describedby': id });
  const tip = h('span', {
    class: 'tooltip-tip',
    role: 'tooltip',
    id,
    popover: 'manual',
    hidden: true,
  });
  const element = h('span', { class: 'tooltip' }, trigger, tip);

  const place = () => {
    const at = trigger.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = tip;
    const room = document.documentElement.clientWidth - width - GAP;
    const above = at.top - height - GAP;
    tip.style.left = `${Math.max(GAP, Math.min(at.left, room))}px`;
    tip.style.top = `${above < GAP ? at.bottom + GAP : above}px`;
  };
  /** @param {Event} event */
  const onOutside = (event) => {
    if (!element.contains(/** @type {Node} */ (event.target))) hide();
  };
  /** @param {KeyboardEvent} event */
  const onKey = (event) => {
    if (event.key !== 'Escape' || tip.hidden) return;
    // Escape closes the tip first and a dialog around it only on the second press.
    event.preventDefault();
    event.stopPropagation();
    hide();
  };
  function show() {
    clearTimeout(leaving);
    if (!tip.hidden) return;
    tip.hidden = false;
    // The top layer keeps it out of reach of anything that scrolls or clips.
    if ('showPopover' in tip) tip.showPopover();
    place();
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', hide, { passive: true, capture: true });
  }
  function hide() {
    clearTimeout(leaving);
    if (tip.hidden) return;
    if ('hidePopover' in tip && tip.matches(':popover-open')) tip.hidePopover();
    tip.hidden = true;
    document.removeEventListener('pointerdown', onOutside);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', hide, { capture: true });
  }

  trigger.addEventListener('focus', show);
  trigger.addEventListener('blur', hide);
  // Always opens and never toggles: a tap also focuses, and would close what focus just opened.
  trigger.addEventListener('click', show);
  element.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'mouse') show();
  });
  element.addEventListener('pointerleave', (event) => {
    // The delay lets the pointer cross the gap, so that the text itself can be hovered.
    if (event.pointerType === 'mouse') leaving = setTimeout(hide, 150);
  });

  /** @param {Partial<TooltipProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    trigger.textContent = props.label;
    tip.textContent = props.text;
  };
  update();
  return { element, update };
}
