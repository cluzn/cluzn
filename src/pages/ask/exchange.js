// One question with everything that belongs to it: the steps, the answer and what can be done with it.
import { h } from '../../lib/dom.js';
import { button } from '../../ui/button.js';
import { copyButton } from '../../ui/copy-button.js';
import { notice } from '../../ui/notice.js';
import { renderAnswer } from './answer.js';
import { preparedCard } from './prepared.js';
import { createSteps } from './steps.js';

/** @typedef {{ kind: 'checked' | 'results' | 'stopped', text: string, links: import('./answer.js').Link[] }} Answer */
/** @typedef {import('./steps.js').Step} Step */

/** Failures that come from the model and not from the question. */
const AWAY = new Set(['ai_offline', 'ai_starting', 'ai_busy', 'ai_timeout']);

/** @param {{ question: string, onAgain: (question: string) => void }} options */
export function createExchange({ question, onAgain }) {
  const state = h(
    'p',
    { class: 'exchange-state small dim', role: 'status' },
    'Sending your question',
  );
  const steps = createSteps();
  const text = h('div', { class: 'answer' });
  const below = h('div', { class: 'exchange-below' });
  const element = h(
    'li',
    { class: 'exchange' },
    h('h2', { class: 'exchange-question', tabindex: '-1' }, question),
    steps.element,
    state,
    text,
    below,
  );
  /** @type {Step[]} */
  const list = [];
  let draft = '';

  const again = () =>
    button({ label: 'Ask again', size: 36, onClick: () => onAgain(question) }).element;
  /** @param {string} words */
  const say = (words) => {
    state.textContent = words;
    state.hidden = words === '';
  };
  const clear = () => {
    draft = '';
    text.replaceChildren();
  };

  /** @param {Answer} answer */
  const finish = ({ kind, text: words, links }) => {
    say('');
    element.classList.remove('is-draft');
    text.replaceChildren(...renderAnswer(words, links, steps.open));
    if (kind === 'results') {
      text.append(...list.map(({ brief }) => h('p', { class: 'answer-result' }, brief)));
    }
    const cards = list
      .filter(({ name, result }) => name === 'cluzn_prepare_transaction' && result.ok)
      .map(({ result }) => preparedCard(result));
    const plain = () =>
      [words, ...(kind === 'results' ? list.map(({ brief }) => brief) : [])].join('\n\n');
    below.replaceChildren(
      ...cards,
      h(
        'div',
        { class: 'exchange-actions' },
        copyButton({ label: 'Copy', text: plain }).element,
        again(),
      ),
    );
  };

  /** @param {Step} step */
  const addStep = (step) => {
    list.push(step);
    steps.add(step);
  };

  return {
    element,
    question,
    addStep,
    finish,

    /** @param {any} event */
    show(event) {
      if (event.type === 'step') addStep(event.step);
      else if (event.type === 'token') {
        draft += event.text;
        element.classList.add('is-draft');
        say('Writing. The numbers are checked at the end');
        text.replaceChildren(...renderAnswer(draft, [], () => {}));
      } else if (event.type === 'correction') {
        clear();
        say('A number had no source. Writing it again');
      } else if (event.type === 'status') {
        if (event.state === 'waiting') {
          say(
            event.place === 1
              ? 'One question is before yours'
              : `${event.place} questions are before yours`,
          );
        } else {
          clear();
          say(event.state === 'thinking' ? 'Thinking. This can take a minute' : 'Looking it up');
        }
      } else if (event.type === 'done') finish(event.answer);
    },

    /** The visitor pressed Stop. */
    stop() {
      say(
        draft === ''
          ? 'You stopped this answer.'
          : 'You stopped this answer. Its numbers were not checked.',
      );
      below.replaceChildren(h('div', { class: 'exchange-actions' }, again()));
    },

    /** @param {import('../../lib/http.js').ApiError} error */
    fail({ code, message }) {
      clear();
      say('');
      element.classList.remove('is-draft');
      const isAway = AWAY.has(code);
      below.replaceChildren(
        notice({
          tone: isAway ? 'warn' : 'bad',
          title: message,
          text: isAway
            ? 'The calculator shows what a loan costs without it.'
            : code === 'too_many_requests'
              ? 'The documentation answers most questions as well.'
              : undefined,
          action: h(
            'div',
            { class: 'exchange-actions' },
            isAway && button({ label: 'Open the calculator', href: '/#cost', size: 36 }).element,
            code === 'too_many_requests'
              ? button({ label: 'Read the docs', href: '/docs', size: 36 }).element
              : again(),
          ),
        }).element,
      );
    },
  };
}
/** @typedef {ReturnType<typeof createExchange>} Exchange */
