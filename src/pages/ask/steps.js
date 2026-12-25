// What the assistant did, as a quiet list. Every step opens and shows exactly what it got.
import { addressOf } from '../../config/addresses.js';
import { addressLink } from '../../config/chain.js';
import { h } from '../../lib/dom.js';
import { formatDate } from '../../lib/time.js';
import { icons } from '../../ui/icons.js';

/** @typedef {{ id: number, name: string, input: Record<string, any>, did: string, brief: string, result: any }} Step */

/** @param {any} source */
function sourceOf({ contract, block, database, time }) {
  if (!contract) return [database, time ? `, last changed ${formatDate(Date.parse(time))}` : ''];
  const address = addressOf(contract);
  return [
    address
      ? h('a', { href: addressLink(address), target: '_blank', rel: 'noreferrer' }, contract)
      : contract,
    ` at block ${Number(block).toLocaleString('en-US')}`,
  ];
}

/** @param {Step} step */
function stepRow({ name, input, did, brief, result }) {
  const sources = result.source ?? [];
  return h(
    'details',
    { class: 'step' },
    h('summary', null, did, icons.down()),
    h(
      'div',
      { class: 'step-body' },
      h('p', { class: 'step-brief' }, brief),
      sources.length > 0 &&
        h(
          'p',
          { class: 'small dim' },
          'Source: ',
          sources.map((/** @type {any} */ source, /** @type {number} */ i) => [
            i > 0 && '; ',
            sourceOf(source),
          ]),
        ),
      h(
        'pre',
        { class: 'step-raw', tabindex: '0', 'aria-label': 'Raw result' },
        `${name}(${JSON.stringify(input)})\n\n${JSON.stringify(result, null, 2)}`,
      ),
    ),
  );
}

export function createSteps() {
  const element = h('ul', { class: 'steps', role: 'list', 'aria-label': 'What was looked up' });
  /** @type {Map<number, HTMLElement>} */
  const rows = new Map();
  return {
    element,
    /** @param {Step} step */
    add(step) {
      const row = stepRow(step);
      rows.set(step.id, row);
      element.append(h('li', null, row));
    },
    /** Opens a step and goes there. @param {number} id */
    open(id) {
      const row = rows.get(id);
      if (!row) return;
      row.setAttribute('open', '');
      row.querySelector('summary')?.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    },
  };
}
