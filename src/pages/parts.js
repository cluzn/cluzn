// Pieces that several pages share.
import { h } from '../lib/dom.js';

/**
 * Fills one of the places a page keeps free for data.
 *
 * @param {string} name
 * @param {...Node} content
 */
export function fillSlot(name, ...content) {
  const place = document.querySelector(`[data-slot="${name}"]`);
  if (!place) throw new Error(`This page has no slot "${name}"`);
  place.replaceChildren(h('div', { class: 'flow' }, content));
}

/** Two columns from 960 px up. @param {Node} wide @param {Node} narrow */
export const split = (wide, narrow) =>
  h(
    'div',
    { class: 'grid' },
    h('div', { class: 'flow', style: { '--span': 7 } }, wide),
    h('div', { class: 'flow', style: { '--span': 5 } }, narrow),
  );
