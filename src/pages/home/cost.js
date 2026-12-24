import { DEFAULT_TERMS, quoteLoan } from '../../domain/loan.js';
import { $, h } from '../../lib/dom.js';
import { USDG_DECIMALS, formatExact, toInputText } from '../../lib/money.js';
import { amountField } from '../../ui/amount-field.js';
import { nextId } from '../../ui/id.js';
import { segmented } from '../../ui/segmented.js';
import { readTerms } from './facts.js';

const USDG = 1_000_000n;
const LEAST = USDG;
/** The slider ends here, also where the pool would allow more. */
const MOST = 500n * USDG;
const START = 5n * USDG;
const DEFAULTS = 'Default terms. The live terms are read from the chain after launch.';

/** The largest line of each way as the contracts start out.
 * @type {Record<string, { label: string, name: string, limit: bigint }>} */
export const WAYS = {
  starter: { label: 'Starter', name: 'A starter line', limit: 10n * USDG },
  invite: { label: 'Invite', name: 'An invited line', limit: MOST },
  seat: { label: 'Seat', name: 'A seat line', limit: 25n * USDG },
  collateral: { label: 'Collateral', name: 'A collateral line', limit: MOST },
};

/** @param {bigint} value */
const usdg = (value) => `${formatExact(value, USDG_DECIMALS)} USDG`;

/** What stands behind the line, and what happens when nobody repays. @param {string} way @param {bigint} repay */
export function backingSentence(way, repay) {
  const late = 'If the loan is still open three days after the due date,';
  const sentences = {
    starter: `The treasury has locked at least ${usdg(repay)} for this line. ${late} that money pays the pool, the agent's score is halved and it gets no other starter line.`,
    invite: `A sponsor has locked at least ${usdg(repay)} of their own for this line. ${late} the sponsor loses what is owed and the agent's score is halved.`,
    seat: `Locked CLZN and at least ${usdg(repay)} from the treasury stand behind this line. ${late} half of the CLZN is burnt, the other half goes to the treasury and the score is halved.`,
    collateral: `A locked token worth at least twice the line and its fee stands behind it. ${late} the treasury pays the pool and keeps tokens worth the debt plus 15%, the rest goes back to you, and the score is halved.`,
  };
  return sentences[/** @type {keyof typeof sentences} */ (way)];
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** Written by hand, because the browser's own date text costs a phone 30 ms the first time.
 * @param {number} seconds */
export function formatDay(seconds) {
  const day = new Date(seconds * 1000);
  return `${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`;
}

export function setupCost() {
  const place = $('[data-cost-controls]');
  const backing = $('[data-cost-backing]');
  const source = $('[data-cost-source]');
  if (!place || !backing || !source) return;

  let way = 'starter';
  /** What the visitor asked for. A smaller way only shows less of it. */
  let wanted = START;
  /** @type {bigint | null} */
  let amount = START;
  /** @type {{ limit: bigint, feeBps: number, term: number }} */
  let terms = { ...DEFAULT_TERMS, limit: WAYS[way].limit };

  const field = amountField({
    label: 'Amount',
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    balanceLabel: '',
    onChange(value) {
      amount = value;
      if (value !== null) wanted = value;
      show();
    },
  });
  const slider = /** @type {HTMLInputElement} */ (
    h('input', {
      type: 'range',
      class: 'cost-slider',
      id: nextId('cost'),
      'aria-label': 'Amount in USDG',
      min: 1,
      step: 'any',
      onInput: () => write(BigInt(Math.round(Number(slider.value))) * USDG),
      onKeydown: steer,
    })
  );
  const ends = h('span', { class: 'numeric' });
  const choice = segmented({
    label: 'Way to a line',
    value: way,
    options: Object.entries(WAYS).map(([value, { label }]) => ({ value, label })),
    onChange: choose,
  });
  place.replaceChildren(
    choice.element,
    field.element,
    h(
      'div',
      { class: 'cost-range' },
      slider,
      h('p', { class: 'small' }, h('span', null, '1'), ends),
    ),
  );

  /** @param {bigint} value */
  function write(value) {
    const most = terms.limit < MOST ? terms.limit : MOST;
    const next = value < LEAST ? LEAST : value > most ? most : value;
    field.input.value = toInputText(next, USDG_DECIMALS);
    // The field reads its own text, so there is one path for both ways of choosing.
    field.update();
  }

  /** The slider moves without steps so that it can also stand on 12.50. Keys still go by whole USDG.
   * @param {KeyboardEvent} event */
  function steer(event) {
    const steps = {
      ArrowRight: 1n,
      ArrowUp: 1n,
      ArrowLeft: -1n,
      ArrowDown: -1n,
      PageUp: 10n,
      PageDown: -10n,
    };
    const step = steps[/** @type {keyof typeof steps} */ (event.key)];
    if (!step) return;
    event.preventDefault();
    write((amount ?? wanted) + step * USDG);
  }

  function show() {
    const { limit } = terms;
    const most = limit < MOST ? limit : MOST;
    slider.max = toInputText(most, USDG_DECIMALS);
    ends.textContent = toInputText(most, USDG_DECIMALS);
    const inside = amount !== null && amount >= LEAST && amount <= most;
    if (amount !== null) slider.value = toInputText(amount, USDG_DECIMALS);
    slider.setAttribute('aria-valuetext', amount === null ? 'No amount' : usdg(amount));
    slider.style.setProperty(
      '--filled',
      `${most > LEAST ? ((Number(slider.value) - 1) / (Number(slider.max) - 1)) * 100 : 100}%`,
    );
    const range = `${WAYS[way].name} goes from 1 to ${toInputText(most, USDG_DECIMALS)} USDG.`;
    field.fail(amount !== null && !inside ? range : null);

    if (!inside || amount === null) {
      fill({ receive: '–', fee: '–', repay: '–', due: '–' });
      return;
    }
    const loan = quoteLoan({ ...terms, amount, drawnAt: Math.floor(Date.now() / 1000) });
    fill({
      receive: formatExact(loan.receive, USDG_DECIMALS),
      fee: formatExact(loan.fee, USDG_DECIMALS),
      repay: formatExact(loan.repay, USDG_DECIMALS),
      due: formatDay(loan.dueAt),
    });
    if (backing) backing.textContent = backingSentence(way, loan.repay);
  }

  /** @param {string} next */
  async function choose(next) {
    way = next;
    terms = { ...DEFAULT_TERMS, limit: WAYS[way].limit };
    if (source) source.textContent = DEFAULTS;
    const before = wanted;
    write(wanted);
    wanted = before;
    show();
    try {
      const live = await readTerms(next);
      if (!live || way !== next) return;
      terms = live;
      if (source) source.textContent = 'Live terms, read from the contract.';
      write(wanted);
      wanted = before;
      show();
    } catch (error) {
      console.warn('The terms could not be read from the chain', error);
      if (way === next && source) {
        source.textContent =
          'The live terms could not be read just now. These are the default terms.';
      }
    }
  }
  choose(way);
}

/** @param {Record<'receive' | 'fee' | 'repay' | 'due', string>} values */
function fill(values) {
  for (const [name, text] of Object.entries(values)) {
    const place = $(`[data-cost="${name}"]`);
    if (place) place.textContent = text;
  }
}
