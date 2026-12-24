import {
  EMPTY_RECORD,
  MAX_SCORE,
  recordDefault,
  recordRepayment,
  scoreOf,
} from '../../domain/score.js';
import { $, h } from '../../lib/dom.js';
import { button } from '../../ui/button.js';
import { meter } from '../../ui/meter.js';
import { explainChange } from './score-words.js';

const COUNT_TIME = 550;
/** Every loan of the simulation: 10 USDG, held for ten days. */
const LOAN = { principal: 10_000_000n, heldFor: 10 * 86_400 };

export function setupScore() {
  const actions = $('[data-score-actions]');
  const number = $('[data-score-number]');
  const bar = $('[data-score-meter]');
  const ledger = $('[data-score-ledger]');
  if (!actions || !number || !bar || !ledger) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let record = EMPTY_RECORD;
  let shown = 0;
  let frame = 0;
  let count = 0;

  const dots = meter({
    label: 'Simulated score',
    value: 0n,
    max: BigInt(MAX_SCORE),
    text: '0 of 1,000',
  });
  bar.replaceChildren(dots.element);
  const nothing = h(
    'li',
    { class: 'ledger-empty' },
    'No loans yet. Press a button to add the first one.',
  );
  ledger.replaceChildren(nothing);

  /** @param {number} score */
  const paint = (score) => {
    shown = score;
    number.textContent = String(score);
    dots.update({
      value: BigInt(score),
      text: `${score === MAX_SCORE ? '1,000' : score} of 1,000`,
    });
  };
  /** @param {number} goal */
  const countTo = (goal) => {
    cancelAnimationFrame(frame);
    if (reduced.matches) {
      paint(goal);
      return;
    }
    const from = shown;
    const began = performance.now();
    const tick = (/** @type {number} */ now) => {
      const t = Math.min(Math.max((now - began) / COUNT_TIME, 0), 1);
      paint(Math.round(from + (goal - from) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  /** @param {string} what @param {typeof record} next */
  const add = (what, next) => {
    const why = explainChange(record, next);
    record = next;
    count += 1;
    const score = scoreOf(record);
    nothing.remove();
    ledger.prepend(
      h(
        'li',
        null,
        h('span', { class: 'ledger-count numeric' }, count),
        h('p', null, h('strong', null, `${what}. `), why),
        h('span', { class: 'ledger-score mono' }, score),
      ),
    );
    ledger.scrollTop = 0;
    countTo(score);
  };
  const reset = () => {
    record = EMPTY_RECORD;
    count = 0;
    ledger.replaceChildren(nothing);
    countTo(0);
  };

  actions.replaceChildren(
    button({
      label: 'Repay on time',
      kind: 'primary',
      onClick: () => add('Repaid on time', recordRepayment(record, { ...LOAN, onTime: true })),
    }).element,
    button({
      label: 'Repay late',
      onClick: () => add('Repaid late', recordRepayment(record, { ...LOAN, onTime: false })),
    }).element,
    button({ label: 'Default', onClick: () => add('Default', recordDefault(record)) }).element,
    button({ label: 'Start again', kind: 'quiet', onClick: reset }).element,
  );
}
