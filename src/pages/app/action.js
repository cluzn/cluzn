// The last look before the wallet opens: what leaves it, what comes back, the fee and the contract.
// Every transaction of the app starts here, and here its steps are shown until it is confirmed.
import './action.css';
import { transactionLink } from '../../config/chain.js';
import { getAddress } from '../../config/addresses.js';
import { h } from '../../lib/dom.js';
import { address } from '../../ui/address.js';
import { button } from '../../ui/button.js';
import { dialog } from '../../ui/dialog.js';
import { keyValue } from '../../ui/key-value.js';
import { toast } from '../../ui/toast.js';
import { txSteps } from '../../ui/tx-steps.js';
import { runSteps } from '../../wallet/transactions.js';

/**
 * @typedef {object} Review
 * @property {string} leaves what leaves the wallet
 * @property {string} returns what comes back, now or later
 * @property {string} fee the fee of Cluzn. The one of the network is shown by the wallet.
 * @property {import('../../config/addresses.js').ContractName} contract
 * @property {string} [note] what else has to be known
 * @property {string} done the title when it is confirmed, for example "Lent 50.00 USDG"
 * @property {import('../../wallet/tx.js').Step[]} steps
 */
/**
 * @typedef {object} Action
 * @property {string} title a verb and its object, also the text of the button: "Lend USDG"
 * @property {Node[]} [fields] what can still be chosen
 * @property {boolean} [danger]
 * @property {() => Review | null} review null while a field has no usable value
 * @property {(hash: `0x${string}`) => void} [afterwards] called once it is confirmed. It handles its own failures.
 */

const NETWORK_FEE = 'Paid in ETH. Your wallet shows it.';
const UNAUDITED = 'This contract has not been audited.';

/** @param {string} hash */
const explorerLink = (hash) =>
  h('a', { href: transactionLink(hash), target: '_blank', rel: 'noreferrer' }, 'View on explorer');

/** @param {Action} action @returns {{ refresh: () => void, element: HTMLElement }} refresh: call it when a field changed */
export function openAction({ title, fields = [], danger = false, review, afterwards }) {
  let isOpen = true;
  const facts = keyValue({ rows: [] });
  const note = h('p', { class: 'action-note' });
  const go = button({
    label: title,
    kind: danger ? 'danger' : 'primary',
    size: 52,
    onClick: () => void send(),
  });
  const cancel = button({ label: 'Cancel', kind: 'quiet', size: 52, onClick: () => box.close() });
  const summary = [...fields, facts.element, note, h('p', { class: 'action-note dim' }, UNAUDITED)];
  const box = dialog({
    title,
    content: summary,
    actions: [go.element, cancel.element],
    onClose() {
      isOpen = false;
      box.element.remove();
    },
  });

  const refresh = () => {
    const now = review();
    go.update({ disabled: now === null });
    facts.update({
      rows: [
        { label: 'Leaves your wallet', value: now?.leaves ?? '–' },
        { label: 'You get', value: now?.returns ?? '–' },
        { label: 'Fee', value: now?.fee ?? '–' },
        { label: 'Network fee', value: NETWORK_FEE },
        ...(now
          ? [{ label: 'Contract', value: address({ value: getAddress(now.contract) }).element }]
          : []),
      ],
    });
    note.textContent = now?.note ?? '';
    note.hidden = !now?.note;
  };

  async function send() {
    const now = review();
    if (!now) return;
    const progress = txSteps({
      steps: now.steps.map(({ label }) => ({ label, state: 'waiting' })),
    });
    const waiting = button({ label: title, kind: 'primary', size: 52, busy: 'Working' });
    box.update({ content: [progress.element], actions: [waiting.element] });
    // The pressed button is gone, and the focus must not fall out of the window.
    waiting.element.focus();
    const { status, hash, message } = await runSteps(now.steps, {
      onChange: (steps) => progress.update({ steps }),
    });
    const done = status === 'confirmed';
    if (done && hash) afterwards?.(hash);
    if (!isOpen) {
      toast({
        tone: done ? 'done' : status === 'failed' ? 'bad' : 'info',
        text: done ? now.done : `${title}: ${message}`,
        action: hash && explorerLink(hash),
      });
      return;
    }
    const close = button({
      label: done ? 'Done' : 'Close',
      kind: done ? 'primary' : 'quiet',
      size: 52,
      onClick: () => box.close(),
    });
    if (done) box.update({ title: now.done, actions: [close.element] });
    else if (status === 'pending') box.update({ actions: [close.element] });
    else {
      const back = button({
        label: 'Try again',
        size: 52,
        onClick() {
          box.update({ content: summary, actions: [go.element, cancel.element] });
          refresh();
          go.element.focus();
        },
      });
      box.update({ actions: [back.element, close.element] });
    }
    close.element.focus();
  }

  refresh();
  box.open();
  return { refresh, element: box.element };
}
