import { $, $$, h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { copyButton } from '../../ui/copy-button.js';
import { tabs } from '../../ui/tabs.js';
import { whenNear } from './near.js';
import { EXAMPLES, localSetup, remoteSetup, toolPath, toolRequest } from './tools-data.js';

const NOT_OPEN = 'The public API is not open yet. Once it is, the real answer appears here.';

export function setupTools() {
  const section = $('[data-tools]');
  const place = $('[data-tools-panel]');
  const setup = $('[data-tools-setup]');
  const note = $('[data-tools-note]');
  if (!section || !place || !setup || !note) return;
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
  let closed = false;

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
    if (!near || closed || answers.has(name)) {
      answer.textContent = closed ? NOT_OPEN : (answers.get(name) ?? '');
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
      answers.set(name, text);
      if (note) note.hidden = true;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      closed = error.status === 404 && answers.size === 0;
      text = closed ? NOT_OPEN : error.message;
    }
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
        [
          'remote',
          'Remote',
          remoteSetup(origin),
          'For any client that can reach a server by address.',
        ],
        ['local', 'Local', localSetup(), 'Runs on your own computer, from a copy of the code.'],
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
