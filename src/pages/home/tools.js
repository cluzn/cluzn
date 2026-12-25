import { $, $$, h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { copyButton } from '../../ui/copy-button.js';
import { tabs } from '../../ui/tabs.js';
import { whenNear } from './near.js';
import {
  EXAMPLES,
  commandSetup,
  localSetup,
  remoteSetup,
  toolPath,
  toolRequest,
} from './tools-data.js';

export function setupTools() {
  const section = $('[data-tools]');
  const place = $('[data-tools-panel]');
  const setup = $('[data-tools-setup]');
  if (!section || !place || !setup) return;
  const { origin } = window.location;
  const items = $$('[data-tool]', section);
  const names = items.map((item) => item.dataset.tool ?? '');

  const request = h('code');
  const answer = h('code');
  const panel = h(
    'div',
    { class: 'tool-panel', id: 'tool-panel' },
    block('Request', request, copyButton({ label: 'Copy', text: () => request.textContent ?? '' })),
    block('Answer', answer),
  );
  const buttons = items.map((item, i) => {
    const title = /** @type {HTMLElement} */ ($('h3', item));
    const control = h(
      'button',
      { type: 'button', 'aria-controls': 'tool-panel', onClick: () => choose(i) },
      names[i],
    );
    title.replaceChildren(control);
    return control;
  });

  let now = 0;
  let near = false;
  /** Answers that arrived. Asking again would only cost the visitor's hourly limit. @type {Map<string, string>} */
  const answers = new Map();

  /** @param {number} index */
  function choose(index) {
    now = index;
    for (const [i, control] of buttons.entries()) {
      control.setAttribute('aria-pressed', String(i === now));
      items[i].classList.toggle('is-open', i === now);
    }
    request.textContent = toolRequest(origin, names[now]);
    put();
    ask(names[now]);
  }

  /** @param {string} name */
  async function ask(name) {
    if (!near || answers.has(name)) {
      answer.textContent = answers.get(name) ?? '';
      return;
    }
    answer.textContent = 'Asking…';
    let text;
    try {
      text = JSON.stringify(
        await api(toolPath(name), { method: 'POST', body: EXAMPLES[name] }),
        null,
        2,
      );
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const { status, code, message, requestId } = error;
      // The API itself said no, for example because there is no agent yet. That is its real answer.
      const isAnswer = status >= 400 && status < 500 && status !== 429 && requestId !== null;
      text = isAnswer ? JSON.stringify({ error: { code, message, requestId } }, null, 2) : message;
      if (!isAnswer) {
        if (names[now] === name) answer.textContent = text;
        return;
      }
    }
    answers.set(name, text);
    if (names[now] === name) answer.textContent = text;
  }

  // On phones the answer opens under the function that was pressed, not below the whole list.
  const narrow = window.matchMedia('(max-width: 899px)');
  const put = () => (narrow.matches ? items[now] : place).append(panel);
  narrow.addEventListener('change', put);

  setup.replaceChildren(
    tabs({
      label: 'Setup',
      items: [
        ['command', 'Claude Code', commandSetup(origin), 'One command in your terminal.'],
        [
          'remote',
          'Remote',
          remoteSetup(origin),
          'For any client that can reach a server by address.',
        ],
        [
          'local',
          'Local',
          localSetup(origin),
          'Runs on your own computer, from a copy of the code.',
        ],
      ].map(([id, label, text, words]) => ({
        id,
        label,
        content: h(
          'div',
          { class: 'tool-setup' },
          h('p', { class: 'dim' }, words),
          block(
            'Configuration',
            h('code', null, text),
            copyButton({ label: 'Copy', text: () => text }),
          ),
        ),
      })),
    }).element,
  );
  choose(0);
  whenNear(section, {
    enter() {
      near = true;
      ask(names[now]);
    },
  });
}

/** @param {string} label @param {HTMLElement} content @param {ReturnType<typeof copyButton>} [copy] */
const block = (label, content, copy) =>
  h(
    'div',
    { class: 'tool-block' },
    h('div', { class: 'tool-block-head' }, h('p', null, label), copy?.element),
    // Focusable, because a long line scrolls sideways and keys must be able to reach its end.
    h('pre', { tabindex: 0, role: 'region', 'aria-label': label }, content),
  );
