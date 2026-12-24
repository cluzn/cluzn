import './address.css';
import { addressLink, transactionLink } from '../config/chain.js';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

/** @param {string} value */
export const shorten = (value) => `${value.slice(0, 6)}…${value.slice(-4)}`;

/** @typedef {{ value: string, kind?: 'address' | 'transaction' }} AddressProps */

/** A shortened address or transaction hash with copy and explorer link. @param {AddressProps} initial */
export function address(initial) {
  let props = { ...initial };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const text = h('span', { class: 'mono' });
  const said = h('span', { class: 'address-said', role: 'status' });
  const copy = h('button', { type: 'button', class: 'address-action', onClick: copyValue });
  const link = h(
    'a',
    { class: 'address-action', target: '_blank', rel: 'noreferrer' },
    icons.external(),
  );
  const element = h('span', { class: 'address' }, text, copy, link, said);

  async function copyValue() {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(props.value);
      said.textContent = 'Copied';
      copy.replaceChildren(icons.check());
    } catch {
      // Browsers refuse this without permission. The full text is still in the tooltip.
      said.textContent = 'Could not copy';
    }
    timer = setTimeout(rest, 2000);
  }
  function rest() {
    said.textContent = '';
    copy.replaceChildren(icons.copy());
  }

  /** @param {Partial<AddressProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { value, kind = 'address' } = props;
    text.textContent = shorten(value);
    text.title = value;
    copy.setAttribute('aria-label', `Copy ${kind} ${shorten(value)}`);
    link.setAttribute('aria-label', `View ${kind} ${shorten(value)} on the explorer`);
    link.setAttribute('href', kind === 'address' ? addressLink(value) : transactionLink(value));
    clearTimeout(timer);
    rest();
  };
  update();
  return { element, update };
}
