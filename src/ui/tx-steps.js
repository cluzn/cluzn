import './tx-steps.css';
import { transactionLink } from '../config/chain.js';
import { h } from '../lib/dom.js';
import { icons } from './icons.js';

const WORDS = {
  waiting: 'Waiting',
  check: 'Checking',
  confirm: 'Confirm in your wallet',
  sent: 'Sent, waiting for the network',
  confirmed: 'Confirmed',
  failed: 'Failed',
  rejected: 'Cancelled',
};

const NOW = new Set(['check', 'confirm', 'sent']);

/** @typedef {import('../wallet/tx.js').StepView} TxStep */

/** The steps of one action, in the order they have to happen. @param {{ steps: TxStep[] }} initial */
export function txSteps(initial) {
  const element = h('ol', { class: 'tx-steps', role: 'list' });

  /** @param {TxStep} step */
  const build = ({ label, state, message, hash }) =>
    h(
      'li',
      { class: 'tx-step', 'data-state': state, 'aria-current': NOW.has(state) ? 'step' : null },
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
        message && h('p', { class: 'tx-step-detail' }, message),
        hash &&
          h(
            'a',
            {
              class: 'tx-step-link',
              href: transactionLink(hash),
              target: '_blank',
              rel: 'noreferrer',
            },
            'View on explorer',
            icons.external(),
          ),
      ),
    );

  /** @param {{ steps: TxStep[] }} change */
  const update = ({ steps }) => element.replaceChildren(...steps.map(build));
  update(initial);
  return { element, update };
}
