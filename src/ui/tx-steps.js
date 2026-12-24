import './tx-steps.css';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

const WORDS = {
  waiting: 'Waiting',
  active: 'In progress',
  confirmed: 'Confirmed',
  failed: 'Failed',
};

/** @typedef {{ label: string, state: keyof typeof WORDS, detail?: Node | string }} TxStep */

/** The steps of one action, in the order they have to happen. @param {{ steps: TxStep[] }} initial */
export function txSteps(initial) {
  const element = h('ol', { class: 'tx-steps', role: 'list' });

  /** @param {TxStep} step */
  const build = ({ label, state, detail }) =>
    h(
      'li',
      { class: 'tx-step', 'data-state': state, 'aria-current': state === 'active' ? 'step' : null },
      h(
        'span',
        { class: 'tx-step-mark', 'aria-hidden': 'true' },
        state === 'confirmed' && icons.check(),
        state === 'failed' && icons.cross(),
      ),
      h(
        'div',
        { class: 'tx-step-body' },
        h('p', { class: 'tx-step-label' }, label),
        h('p', { class: 'tx-step-word' }, WORDS[state]),
        detail && h('div', { class: 'tx-step-detail' }, detail),
      ),
    );

  /** @param {{ steps: TxStep[] }} change */
  const update = ({ steps }) => element.replaceChildren(...steps.map(build));
  update(initial);
  return { element, update };
}
