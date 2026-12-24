import { h } from '../../lib/dom.js';
import { CLZN_DECIMALS } from '../../lib/money.js';
import { amountField } from '../../ui/amount-field.js';
import { button } from '../../ui/button.js';
import { panel } from '../../ui/panel.js';
import { segmented } from '../../ui/segmented.js';
import { stat } from '../../ui/stat.js';
import { fillSlot, notOpenYet, split } from '../parts.js';

const amount = amountField({ label: 'Amount', symbol: 'CLZN', decimals: CLZN_DECIMALS });
const submit = button({ label: 'Stake CLZN', kind: 'primary', size: 52, disabled: true });
const way = segmented({
  label: 'What to do',
  value: 'stake',
  options: [
    { value: 'stake', label: 'Stake' },
    { value: 'unstake', label: 'Unstake' },
  ],
  onChange(value) {
    submit.update({ label: value === 'stake' ? 'Stake CLZN' : 'Unstake CLZN' });
    amount.update({ balanceLabel: value === 'stake' ? 'Balance' : 'Staked' });
  },
});

const form = panel({
  content: [way.element, amount.element, submit.element, notOpenYet('Staking')],
});
const facts = h(
  'div',
  { class: 'flow' },
  h(
    'div',
    { class: 'stats' },
    stat({ label: 'Staked by everyone', value: null }).element,
    stat({ label: 'Your share', value: null }).element,
    stat({ label: 'USDG to claim', value: null }).element,
  ),
  h('div', null, button({ label: 'Claim USDG', disabled: true }).element),
  h(
    'p',
    { class: 'dim small' },
    'Fees arrive when the protocol earns them, so there is no fixed rate and none is shown here.',
  ),
);
fillSlot('stake', split(form.element, facts));
