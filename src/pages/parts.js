// Pieces that several pages share.
import { h } from '../lib/dom.js';
import { notice } from '../ui/notice.js';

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

/** @param {string} what for example "Lending" */
export const notOpenYet = (what) =>
  notice({
    title: `${what} is not open yet`,
    text: 'The contracts have not been deployed. Until then nothing on this page can move money.',
  }).element;

/** Two columns from 768 px up. @param {Node} wide @param {Node} narrow */
export const split = (wide, narrow) =>
  h(
    'div',
    { class: 'grid' },
    h('div', { class: 'flow', style: { '--span': 7 } }, wide),
    h('div', { class: 'flow', style: { '--span': 5 } }, narrow),
  );

export const SET_AT_LAUNCH = 'Set at launch';
