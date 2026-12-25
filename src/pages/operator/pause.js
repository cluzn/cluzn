// The emergency stop. One press can stop everything, and only the admin can open it again, so it asks
// for a typed word first.
import { pauseAll } from '../../chain/writes.js';
import { h } from '../../lib/dom.js';
import { button } from '../../ui/button.js';
import { field } from '../../ui/field.js';
import { openAction } from '../app/action.js';
import { keyed } from '../app/shared.js';
import { writeDown } from './console-api.js';

const WORD = 'PAUSE';

/** @param {{ guarded: number, reload: () => void }} context */
function openPause({ guarded, reload }) {
  let refresh = () => {};
  const typed = field({
    label: `Type ${WORD} to confirm`,
    attributes: { autocomplete: 'off', autocapitalize: 'characters', spellcheck: false },
    onInput: () => refresh(),
  });
  ({ refresh } = openAction({
    title: 'Pause everything',
    danger: true,
    fields: [typed.element],
    review: () =>
      typed.input.value.trim() === WORD
        ? {
            leaves: 'Nothing',
            returns: `${guarded} contracts are paused`,
            fee: 'None',
            contract: 'CluznGuard',
            note: 'New deposits, lines, loans, stakes, purchases and machines stop at once. Withdrawing, repaying, unstaking and refunds stay open. The guard cannot open anything again: the admin has to do that in each contract.',
            done: 'Paused everything',
            steps: pauseAll(),
          }
        : null,
    afterwards: writeDown(reload),
  }));
}

/** @param {{ mayPause: boolean, guarded: number, reload: () => void }} context */
export const pausePart = ({ mayPause, guarded, reload }) => [
  h(
    'p',
    { class: 'block-lead' },
    `Stops everything new in ${guarded} contracts. Whatever people already have in Cluzn they can still take out.`,
  ),
  !mayPause &&
    h(
      'p',
      { class: 'line-note' },
      'Your wallet does not have GUARDIAN_ROLE on CluznGuard, so it cannot pause.',
    ),
  h(
    'div',
    null,
    keyed(
      'pause-all',
      button({
        label: 'Pause everything',
        kind: 'danger',
        disabled: !mayPause,
        onClick: () => openPause({ guarded, reload }),
      }),
    ),
  ),
];
