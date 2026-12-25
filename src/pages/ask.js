import '../scenes/scene.css';
import './ask.css';
import { $, h } from '../lib/dom.js';
import { postForEvents } from '../lib/events.js';
import { ApiError, api } from '../lib/http.js';
import { takeQuestion } from '../lib/question.js';
import { button } from '../ui/button.js';
import { field } from '../ui/field.js';
import { notice } from '../ui/notice.js';
import { wallet } from '../wallet/index.js';
import { createExchange } from './ask/exchange.js';
import { createFace } from './ask/face.js';
import { createThreads } from './ask/threads.js';
import { fillSlot } from './parts.js';

/** @typedef {import('./ask/exchange.js').Exchange} Exchange */

/** How many earlier questions go along when nothing is saved on the server. */
const REMEMBERED = 2;
const EXAMPLES = [
  'What would 25 USDG cost me for 30 days?',
  'What does a default cost the sponsor?',
  'How is the score counted?',
];

const [side, mind, voice] = ['[data-ask-side]', '[data-mind]', '[data-voice]'].map((name) =>
  $(name),
);
const face =
  side && mind && voice
    ? createFace({
        side,
        mind: /** @type {HTMLCanvasElement} */ (mind),
        voice: /** @type {HTMLCanvasElement} */ (voice),
      })
    : null;

/** @type {AbortController | null} */
let running = null;
/** The conversation on the server that the next question belongs to. @type {string | null} */
let threadId = null;
/** @type {{ question: string, answer: string }[]} */
let said = [];

const talk = h('ol', { class: 'talk', role: 'list', hidden: true });
const question = field({
  label: 'Your question',
  hint: 'Do not write private keys or passwords here.',
  rows: 3,
  attributes: { maxlength: 2000, enterkeyhint: 'send' },
  onInput: () => question.update({ error: null }),
});
const send = button({ label: 'Ask', kind: 'primary', size: 52, type: 'submit' });
const stop = button({ label: 'Stop', size: 52, onClick: () => running?.abort() });
const fresh = button({ label: 'New conversation', kind: 'quiet', size: 52, onClick: startOver });
stop.element.hidden = true;
fresh.element.hidden = true;

const examples = h(
  'div',
  { class: 'ask-examples-block' },
  h('h2', { class: 'heading' }, 'You could ask'),
  h(
    'ul',
    { role: 'list' },
    EXAMPLES.map((text) =>
      h(
        'li',
        null,
        h(
          'button',
          {
            type: 'button',
            class: 'example',
            // Only writes it into the field, so that it can be changed before it is sent.
            onClick() {
              question.input.value = text;
              question.input.focus();
            },
          },
          text,
        ),
      ),
    ),
  ),
);

const threads = createThreads({
  onOpen: (id) => void openThread(id),
  onDeleted(id) {
    if (id === threadId) startOver();
  },
});

/** @param {boolean} isBusy */
function setBusy(isBusy) {
  send.update({ disabled: isBusy });
  stop.element.hidden = !isBusy;
  fresh.element.hidden = isBusy || talk.childElementCount === 0;
}

function startOver() {
  running?.abort();
  threadId = null;
  said = [];
  talk.replaceChildren();
  talk.hidden = true;
  examples.hidden = false;
  setBusy(false);
  question.input.focus();
}

/** @param {string} text */
function addExchange(text) {
  const exchange = createExchange({ question: text, onAgain: (again) => void ask(again) });
  talk.append(exchange.element);
  talk.hidden = false;
  examples.hidden = true;
  return exchange;
}

/** @param {string} text */
async function ask(text) {
  if (running) return;
  const mine = new AbortController();
  running = mine;
  const exchange = addExchange(text);
  setBusy(true);
  face?.work();
  exchange.element.scrollIntoView({ block: 'nearest' });
  try {
    const body = {
      question: text,
      ...(threadId ? { threadId } : { before: said.slice(-REMEMBERED) }),
    };
    let isDone = false;
    for await (const event of postForEvents('/api/ai/ask', body, mine.signal)) {
      if (event.type === 'error') {
        throw new ApiError(0, event.code, event.message, event.requestId);
      }
      exchange.show(event);
      if (event.type === 'token') face?.speak(event.text);
      else if (event.type === 'done') {
        isDone = true;
        said.push({ question: text, answer: event.answer.text.slice(0, 4_000) });
        if (event.threadId && wallet.get().signedIn) {
          threadId = event.threadId;
          void threads.refresh();
        }
      } else face?.work();
    }
    if (!isDone) throw new ApiError(0, 'broken', 'The answer broke off. Please ask again.');
  } catch (error) {
    if (mine.signal.aborted) exchange.stop();
    else {
      if (!(error instanceof ApiError)) console.error(error);
      exchange.fail(
        error instanceof ApiError
          ? error
          : new ApiError(0, 'broken', 'The answer could not be shown. Please ask again.'),
      );
    }
  } finally {
    if (running === mine) {
      running = null;
      setBusy(false);
    }
    face?.rest();
  }
}

/** @param {string} id */
async function openThread(id) {
  if (running) return;
  try {
    const { messages } = await api(`/api/ai/threads/${id}`);
    startOver();
    threadId = id;
    for (const [i, { role, text, detail }] of messages.entries()) {
      if (role !== 'assistant' || messages[i - 1]?.role !== 'user') continue;
      const exchange = addExchange(messages[i - 1].text);
      for (const step of detail?.steps ?? []) exchange.addStep(step);
      exchange.finish({ kind: detail?.kind ?? 'stopped', text, links: detail?.links ?? [] });
    }
    setBusy(false);
    const first = /** @type {HTMLElement | null} */ (talk.querySelector('.exchange-question'));
    first?.focus({ preventScroll: true });
    talk.scrollIntoView({ block: 'start' });
  } catch (error) {
    trouble.replaceChildren(
      notice({
        tone: 'bad',
        title: 'This conversation could not be opened',
        text: /** @type {Error} */ (error).message,
      }).element,
    );
  }
}
const trouble = h('div');

fillSlot(
  'ask',
  h(
    'div',
    { class: 'ask flow' },
    examples,
    talk,
    trouble,
    h(
      'form',
      {
        class: 'ask-form',
        onSubmit(/** @type {Event} */ event) {
          event.preventDefault();
          const text = question.input.value.trim();
          trouble.replaceChildren();
          if (text === '') {
            question.update({ error: 'Write a question first.' });
            question.input.focus();
          } else if (!running) {
            question.input.value = '';
            void ask(text);
          }
        },
      },
      question.element,
      h('div', { class: 'ask-actions' }, send.element, stop.element, fresh.element),
      h(
        'p',
        { class: 'small dim' },
        'Answers come from a small language model. Every number is checked against the chain, the words are not. It gives no investment advice.',
      ),
    ),
    threads.element,
  ),
);
question.input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
  // Enter sends, as in every chat. With Shift it is a new line.
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  /** @type {HTMLInputElement} */ (question.input).form?.requestSubmit();
});

let wasSignedIn = false;
const onSession = () => {
  const { signedIn } = wallet.get();
  if (signedIn === wasSignedIn) return;
  wasSignedIn = signedIn;
  if (signedIn) void threads.refresh();
  else {
    threads.clear();
    // What was saved for one person must not stay open for the next one at this screen.
    if (threadId) startOver();
  }
};
wallet.subscribe(({ signedIn }) => signedIn, onSession);
onSession();

const passed = takeQuestion().trim();
if (passed !== '') void ask(passed);
