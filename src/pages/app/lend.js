import { h } from '../../lib/dom.js';
import { USDG_DECIMALS } from '../../lib/money.js';
import { amountField } from '../../ui/amount-field.js';
import { button } from '../../ui/button.js';
import { sparkline } from '../../ui/chart.js';
import { keyValue } from '../../ui/key-value.js';
import { meter } from '../../ui/meter.js';
import { panel } from '../../ui/panel.js';
import { segmented } from '../../ui/segmented.js';
import { stat } from '../../ui/stat.js';
import { fillSlot, notOpenYet, split } from '../parts.js';

const amount = amountField({ label: 'Amount', symbol: 'USDG', decimals: USDG_DECIMALS });
const submit = button({ label: 'Lend USDG', kind: 'primary', size: 52, disabled: true });
const way = segmented({
  label: 'What to do',
  value: 'lend',
  options: [
    { value: 'lend', label: 'Lend' },
    { value: 'withdraw', label: 'Withdraw' },
  ],
  onChange(value) {
    submit.update({ label: value === 'lend' ? 'Lend USDG' : 'Withdraw USDG' });
    amount.update({ balanceLabel: value === 'lend' ? 'Balance' : 'Available now' });
  },
});

const form = panel({
  content: [
    way.element,
    amount.element,
    keyValue({
      rows: [
        { label: 'Your share of the pool', value: null },
        { label: 'Worth today', value: null },
      ],
    }).element,
    submit.element,
    notOpenYet('Lending'),
  ],
});
const pool = h(
  'div',
  { class: 'flow' },
  meter({ label: 'Lent out', value: null, max: 100n }).element,
  h(
    'div',
    { class: 'stats' },
    stat({ label: 'Supplied', value: null }).element,
    stat({ label: 'Fees still unlocking', value: null }).element,
  ),
  h(
    'p',
    { class: 'dim small' },
    'You can withdraw what is not lent out at that moment. Fees unlock over three days.',
  ),
);

fillSlot('lend', split(form.element, pool));
fillSlot(
  'history',
  sparkline({
    title: 'Since the pool opened',
    points: [],
    format: String,
    emptyText: 'The pool has not opened, so there is no price to draw.',
  }).element,
);
