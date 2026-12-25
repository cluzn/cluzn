// Buying minutes: a model, whole hours and a term. The total is always the one of the contract.
import { client } from '../../chain/index.js';
import { readQuote } from '../../chain/desk.js';
import { buyMinutes } from '../../chain/writes.js';
import { mostFor } from '../../domain/compute.js';
import { h } from '../../lib/dom.js';
import { USDG_DECIMALS, formatExact, formatPercentBps, formatUsdg } from '../../lib/money.js';
import { formatDate, fromChainSeconds, relativeTime } from '../../lib/time.js';
import { field } from '../../ui/field.js';
import { keyValue } from '../../ui/key-value.js';
import { notice } from '../../ui/notice.js';
import { panel } from '../../ui/panel.js';
import { segmented } from '../../ui/segmented.js';
import { select } from '../../ui/select.js';
import { openAction } from '../app/action.js';
import { walletButton } from '../app/shared.js';
import { isFresh } from './prices.js';
import { readWhole } from './whole.js';

const MOST_HOURS = 720;
/** Digits typed one after the other should be one question. */
const PAUSE = 250;

/** @typedef {import('../../chain/desk.js').Desk} Desk */

/** @param {string} text */
const readHours = (text) => readWhole(text, { most: MOST_HOURS, unit: 'hours' });

/** Every digit, because this is a limit. @param {bigint} amount */
const exact = (amount) => `${formatExact(amount, USDG_DECIMALS)} USDG`;

/** What the term costs extra. @param {number} premiumBps */
const premiumText = (premiumBps) =>
  premiumBps === 0 ? 'None' : `${formatPercentBps(premiumBps)}, already in the total`;

export function buyPart() {
  /** @type {Desk | null} */
  let desk = null;
  let now = 0;
  /** @type {bigint | null} */
  let gpuId = null;
  let days = 30;
  /** @type {{ key: string, cost: bigint } | null} */
  let quote = null;
  /** The question that is on its way or was answered last. */
  let asked = '';
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  const model = select({
    label: 'Model',
    options: [],
    value: '',
    onChange(value) {
      gpuId = BigInt(value);
      draw();
    },
  });
  const hours = field({
    label: 'Hours',
    hint: `Whole hours, from 1 to ${MOST_HOURS}.`,
    attributes: { inputmode: 'numeric', autocomplete: 'off', placeholder: '0' },
    onInput: () => draw(),
  });
  const terms = h('div');
  const facts = keyValue({ rows: [] });
  const state = h('div');
  const submit = walletButton({
    label: 'Buy GPU time',
    kind: 'primary',
    size: 52,
    disabled: true,
    onClick: () => review(),
  });
  const fields = h(
    'div',
    { class: 'panel-stack' },
    model.element,
    hours.element,
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, 'Use them within'),
      terms,
      h(
        'p',
        { class: 'field-hint' },
        'After that date no new machine starts, and you can still take back what is left.',
      ),
    ),
    facts.element,
  );
  const element = panel({
    title: 'Buy GPU time',
    content: [fields, state, submit.element],
  }).element;

  const onSale = () => desk?.gpus.filter(({ enabled }) => enabled) ?? [];
  /** What is chosen, or null while something is missing. */
  const wish = () => {
    const { value: amount } = readHours(hours.input.value);
    const gpu = onSale().find(({ id }) => id === gpuId);
    const term = desk?.terms.find((item) => item.days === days);
    if (amount === null || !gpu || !term) return null;
    return { gpu, term, hours: amount, minutes: amount * 60, key: `${gpu.id}:${amount}:${days}` };
  };

  /** Asks the contract, but only once for the same question at the same price. */
  function ask() {
    const now = wish();
    clearTimeout(timer);
    if (!now) return;
    const question = `${now.key}:${now.gpu.price}:${now.term.premiumBps}:${now.gpu.updatedAt}`;
    if (question === asked) return;
    timer = setTimeout(async () => {
      asked = question;
      try {
        const cost = await readQuote(client, { gpuId: now.gpu.id, minutes: now.minutes, days });
        if (asked !== question) return;
        quote = { key: now.key, cost };
        draw();
      } catch (error) {
        if (asked === question) asked = '';
        console.warn('The total could not be read', error);
      }
    }, PAUSE);
  }

  /** @returns {Node | null} why nothing can be bought right now */
  function obstacle() {
    if (!desk) return null;
    if (onSale().length === 0) {
      return notice({
        title: 'GPU time is not on sale yet',
        text: 'No GPU has a price yet. Until one has, nothing can be bought here.',
      }).element;
    }
    if (desk.paused) {
      return notice({
        tone: 'warn',
        title: 'Buying is paused right now',
        text: 'Machines that run keep running, and you can still take back what you did not use.',
      }).element;
    }
    const gpu = onSale().find(({ id }) => id === gpuId);
    if (gpu && !isFresh(gpu, now, desk.priceMaxAge)) {
      const time = fromChainSeconds(gpu.updatedAt);
      return notice({
        tone: 'warn',
        title: 'This price is too old to buy at',
        text: `It was last updated ${relativeTime(time)}, on ${formatDate(time)}. Buying opens again with the next update.`,
      }).element;
    }
    return null;
  }

  function draw() {
    const models = onSale();
    if (!models.some(({ id }) => id === gpuId)) gpuId = models[0]?.id ?? null;
    fields.hidden = desk !== null && models.length === 0;
    model.update({
      options: models.map(({ id, name }) => ({ value: String(id), label: name })),
      value: String(gpuId ?? ''),
    });
    hours.update({ error: readHours(hours.input.value).error });
    const chosen = wish();
    const cost = chosen && quote?.key === chosen.key ? quote.cost : null;
    const gpu = models.find(({ id }) => id === gpuId);
    const term = desk?.terms.find((item) => item.days === days);
    facts.update({
      rows: [
        { label: 'Price of an hour', value: gpu ? formatUsdg(gpu.price) : '–' },
        { label: `Premium for ${days} days`, value: term ? premiumText(term.premiumBps) : '–' },
        { label: 'Total', value: cost === null ? '–' : exact(cost) },
        {
          label: 'The most you can pay',
          value: cost === null ? '–' : exact(mostFor(cost)),
        },
      ],
    });
    const reason = obstacle();
    state.replaceChildren(...(reason ? [reason] : []));
    state.hidden = !reason;
    submit.element.hidden = desk !== null && models.length === 0;
    submit.update({ disabled: cost === null || reason !== null });
    if (!reason) ask();
  }

  function review() {
    const chosen = wish();
    if (!chosen || !desk || quote?.key !== chosen.key) return;
    const { cost } = quote;
    const most = mostFor(cost);
    const what = `${chosen.hours} ${chosen.hours === 1 ? 'hour' : 'hours'} of ${chosen.gpu.name}`;
    const { refundFeeBps } = desk;
    const until = formatDate(fromChainSeconds(now + days * 86_400));
    openAction({
      title: 'Buy GPU time',
      review: () => ({
        leaves: `${exact(cost)}, and never more than ${exact(most)}`,
        returns: `${what}, until ${until}`,
        fee: 'None now',
        contract: 'CluznCompute',
        note: `The price is locked. You can take back what you do not use, minus ${formatPercentBps(refundFeeBps)}. If the price rises before this is confirmed you pay at most 1% more, or nothing happens.`,
        done: `Bought ${what}`,
        steps: buyMinutes({ gpuId: chosen.gpu.id, minutes: chosen.minutes, days, most, what }),
      }),
    });
  }

  let shownTerms = '';
  return {
    element,
    /** @param {Desk} next @param {number} time seconds, the clock of the chain */
    update(next, time) {
      desk = next;
      now = time;
      if (!desk.terms.some((term) => term.days === days)) days = desk.terms[0]?.days ?? 0;
      const options = desk.terms.map((term) => ({
        value: String(term.days),
        label: `${term.days} days`,
      }));
      const print = JSON.stringify(options);
      if (print !== shownTerms) {
        shownTerms = print;
        terms.replaceChildren(
          segmented({
            label: 'Use them within',
            value: String(days),
            options,
            onChange(value) {
              days = Number(value);
              draw();
            },
          }).element,
        );
      }
      draw();
    },
  };
}
