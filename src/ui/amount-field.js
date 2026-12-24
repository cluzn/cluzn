import './amount-field.css';
import { h } from '../lib/dom.js';
import { formatFixed, parseUnitsSafe, toInputText } from '../lib/money.js';
import { field } from './field.js';

/**
 * @typedef {object} AmountProps
 * @property {string} label
 * @property {string} symbol
 * @property {number} decimals
 * @property {bigint | null} [balance] the most that can be entered. null: not known, so not checked
 * @property {string} [balanceLabel] empty where a balance means nothing
 * @property {string} [hint]
 * @property {boolean} [disabled]
 * @property {(value: bigint | null) => void} [onChange] null while the text is not a usable amount
 */

/** @param {string} text @param {AmountProps} props @returns {{ value: bigint | null, error: string | null }} */
function check(text, { symbol, decimals, balance }) {
  const result = parseUnitsSafe(text, decimals);
  if (!result.ok) {
    // A lone dot is the start of ".5" and not a mistake yet.
    if (result.reason === 'empty' || text.trim() === '.') return { value: null, error: null };
    const errors = {
      negative: 'Enter an amount above zero.',
      'not-a-number': 'Use digits and one dot, for example 12.50.',
      'too-many-decimals': `${symbol} has at most ${decimals} digits after the dot.`,
      'too-large': 'This number is too large.',
    };
    return { value: null, error: errors[result.reason] };
  }
  if (balance !== null && balance !== undefined && result.value > balance) {
    return { value: null, error: `The most you can enter is ${toInputText(balance, decimals)}.` };
  }
  return { value: result.value === 0n ? null : result.value, error: null };
}

/**
 * An amount of a token. The text belongs to the person typing: it is read, never tidied up. Only Max
 * writes into it.
 *
 * @param {AmountProps} initial
 */
export function amountField(initial) {
  /** @type {AmountProps} */
  let props = { ...initial };
  /** @type {bigint | null} */
  let value = null;
  /** @type {string | null} */
  let refusal = null;

  const max = h('button', { class: 'amount-max', type: 'button' }, 'Max');
  const symbol = h('span', { class: 'amount-symbol' });
  const base = field({
    label: props.label,
    attributes: { inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00' },
    onInput: () => read(),
  });
  base.element.classList.add('amount');
  base.box.append(symbol, max);

  function read() {
    const result = check(base.input.value, props);
    base.update({ error: result.error ?? refusal });
    if (result.value === value) return;
    value = result.value;
    props.onChange?.(value);
  }

  max.addEventListener('click', () => {
    if (props.balance === null || props.balance === undefined) return;
    base.input.value = toInputText(props.balance, props.decimals);
    read();
    base.input.focus();
  });

  /** @param {Partial<AmountProps>} [change] */
  const update = (change = {}) => {
    props = { ...props, ...change };
    const { label, hint, disabled = false, balance = null, balanceLabel = 'Balance' } = props;
    symbol.textContent = props.symbol;
    max.hidden = balance === null;
    max.toggleAttribute('disabled', disabled || balance === 0n);
    max.setAttribute('aria-label', `Use the most: ${label}`);
    // A dash, because an unknown balance is not a balance of zero.
    const shown = balance === null ? '–' : formatFixed(balance, props.decimals, 2);
    base.update({ label, hint, disabled, aside: balanceLabel && `${balanceLabel} ${shown}` });
    read();
  };
  /** A rule of the page on top of the ones above. @param {string | null} text null when it is kept */
  const fail = (text) => {
    refusal = text;
    base.update({ error: check(base.input.value, props).error ?? refusal });
  };
  update();
  return { element: base.element, input: base.input, update, fail, value: () => value };
}
