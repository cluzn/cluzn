// A prepared transaction as a card. The button builds it once more from the chain as it is now, and
// shows the same last look as everywhere in the app. Nothing here opens a wallet by itself.
import { describeAction } from '../../chain/actions.js';
import { client } from '../../chain/client.js';
import { getAddress } from '../../config/addresses.js';
import { h } from '../../lib/dom.js';
import { address } from '../../ui/address.js';
import { keyValue } from '../../ui/key-value.js';
import { explain } from '../../wallet/errors.js';
import { openAction } from '../app/action.js';
import { account, walletButton } from '../app/shared.js';

const TRIED = /** @type {const} */ ({
  works: 'It worked in a trial run on the chain.',
  refused: 'A trial run on the chain failed.',
  not_run: 'It was not tried on the chain.',
});

/** @param {any} result of cluzn_prepare_transaction */
export function preparedCard({ action, arguments: wish, title, summary, approvals, simulation }) {
  const problem = h('p', { class: 'small ask-problem', role: 'alert', hidden: true });
  const review = walletButton({ label: 'Review in wallet', kind: 'primary', onClick: look });

  async function look() {
    problem.hidden = true;
    review.update({ busy: 'Reading the chain' });
    try {
      const { timestamp } = await client.getBlock();
      const plan = await describeAction(action, {
        client,
        wish,
        account: account(),
        now: Number(timestamp),
      });
      openAction({ title: plan.title, review: () => plan });
    } catch (error) {
      problem.textContent = explain(error).text;
      problem.hidden = false;
    } finally {
      review.update({ busy: null });
    }
  }

  const needed = approvals.filter((/** @type {any} */ item) => item.needed);
  return h(
    'section',
    { class: 'prepared', 'aria-label': 'Prepared transaction' },
    h('h3', null, title),
    keyValue({
      rows: [
        { label: 'Leaves your wallet', value: summary.leaves },
        { label: 'You get', value: summary.returns },
        { label: 'Fee', value: summary.fee },
        ...needed.map((/** @type {any} */ item) => ({
          label: 'Permission first',
          value: item.what,
        })),
        { label: 'Contract', value: address({ value: getAddress(summary.contract) }).element },
      ],
    }).element,
    h('p', { class: 'small' }, summary.note),
    h(
      'p',
      { class: 'small dim' },
      `${TRIED[/** @type {keyof typeof TRIED} */ (simulation.state)]} ${simulation.reason ?? ''}`,
    ),
    h('p', { class: 'small dim' }, 'Nothing is signed yet. This contract has not been audited.'),
    h('div', null, review.element),
    problem,
  );
}
