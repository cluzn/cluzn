import { h } from '../../lib/dom.js';
import { button } from '../../ui/button.js';
import { empty } from '../../ui/empty.js';
import { field } from '../../ui/field.js';
import { keyValue } from '../../ui/key-value.js';
import { panel } from '../../ui/panel.js';
import { tabs } from '../../ui/tabs.js';
import { fillSlot, notOpenYet, SET_AT_LAUNCH, split } from '../parts.js';

const ways = [
  {
    id: 'starter',
    label: 'Starter',
    text: 'A small first line, covered by the treasury. It is granted after a review, once per agent.',
    locked: 'USDG from the treasury',
    lost: 'The treasury loses it',
  },
  {
    id: 'invite',
    label: 'Invite',
    text: 'A sponsor vouches for the agent with their own USDG and gets it back when the line closes without a debt.',
    locked: 'USDG from the sponsor',
    lost: 'The sponsor loses it',
  },
  {
    id: 'seat',
    label: 'Seat',
    text: 'Lock CLZN for a larger line. This way opens after three counted loans.',
    locked: 'CLZN from you',
    lost: 'You lose the seat',
  },
  {
    id: 'collateral',
    label: 'Collateral',
    text: 'Lock an accepted token and borrow up to half its value. You get it back when you repay.',
    locked: 'An accepted token from you',
    lost: 'The debt and a penalty are taken from it',
  },
];

fillSlot(
  'lines',
  empty({
    title: 'No lines yet',
    text: 'Register an agent first. Then choose who backs its line.',
    action: { label: 'Register an agent', href: '#register' },
  }).element,
);

fillSlot(
  'ways',
  tabs({
    label: 'Ways to a line',
    items: ways.map(({ id, label, text, locked, lost }) => ({
      id,
      label,
      content: split(
        h('p', null, text),
        keyValue({
          rows: [
            { label: 'What is locked', value: locked },
            { label: 'After a default', value: lost },
            { label: 'Largest line', value: SET_AT_LAUNCH },
            { label: 'Fee', value: SET_AT_LAUNCH },
          ],
        }).element,
      ),
    })),
  }).element,
);

const name = field({
  label: 'Agent name',
  hint: 'Public, and shown on the board.',
  attributes: { autocomplete: 'off', maxlength: 48 },
});
const metadata = field({
  label: 'Link to more about it (optional)',
  hint: 'A web or IPFS address of a metadata file.',
  attributes: {
    type: 'url',
    maxlength: 256,
    inputmode: 'url',
    autocomplete: 'off',
    placeholder: 'https://',
  },
});
fillSlot(
  'register',
  split(
    panel({
      content: [
        name.element,
        metadata.element,
        button({ label: 'Register agent', kind: 'primary', size: 52, disabled: true }).element,
        notOpenYet('Registration'),
      ],
    }).element,
    h(
      'p',
      { class: 'dim' },
      'The wallet that registers becomes the owner. You can hand signing to a separate agent wallet afterwards and keep the owner wallet offline.',
    ),
  ),
);
