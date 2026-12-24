// Asking for a starter line. It is saved for the operator, who grants it from their own wallet.
import { h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { formatDay } from '../../lib/time.js';
import { tellProblem } from '../../shell/wallet-panel.js';
import { button } from '../../ui/button.js';
import { field } from '../../ui/field.js';
import { notice } from '../../ui/notice.js';
import { wallet } from '../../wallet/index.js';

const FEWEST = 20;
const MOST = 1_000;

/** @typedef {{ status: 'waiting' | 'granted' | 'declined', createdAt: string, answer: string | null }} Request */

/** @returns {import('./borrow-ways.js').Form} */
export function starterForm() {
  /** @type {bigint | null} */
  let agentId = null;
  /** @type {Request | null} */
  let request = null;
  let asked = '';
  let busy = false;

  const answer = notice({ title: '' });
  const purpose = field({
    label: 'What the agent does, and how it earns what it repays',
    hint: `${FEWEST} to ${MOST} characters. Only the operator reads this.`,
    rows: 5,
    attributes: { maxlength: MOST },
    onInput: () => draw(),
  });
  const send = button({
    label: 'Ask for a starter line',
    kind: 'primary',
    size: 52,
    onClick: () => void submit(),
  });
  const form = h(
    'div',
    { class: 'flow' },
    purpose.element,
    h('div', null, send.element),
    h(
      'p',
      { class: 'dim small' },
      'You sign a message to prove that the agent is yours. That costs nothing and moves nothing. A request is not a promise: a line opens only when the operator grants it.',
    ),
  );
  const element = h('div', { class: 'flow' }, answer.element, form);

  function draw() {
    const waiting = request?.status === 'waiting';
    answer.element.hidden = !request;
    if (request) {
      const day = formatDay(Date.parse(request.createdAt));
      answer.update(
        {
          waiting: {
            title: 'Your request waits for an answer',
            text: `Sent on ${day}. You see the answer here.`,
          },
          granted: {
            title: 'Your request was granted',
            text: 'The line is listed under Your lines as soon as it is open.',
          },
          declined: {
            title: 'Your request was declined',
            text: `The answer: ${request.answer ?? ''} You can ask again.`,
          },
        }[request.status],
      );
    }
    form.hidden = waiting;
    send.update({
      disabled: purpose.input.value.trim().length < FEWEST,
      busy: busy ? 'Sending' : null,
    });
  }

  /** @param {bigint} id */
  async function load(id) {
    const key = `${wallet.get().address}:${id}`;
    if (wallet.get().status !== 'signedIn' || asked === key) return;
    asked = key;
    try {
      const answered = await api(`/api/starter-requests?agent=${id}`);
      if (id !== agentId) return;
      ({ request } = answered);
      draw();
    } catch (error) {
      // The form still works, and says itself when a request is already waiting.
      console.warn('The last request could not be read', error);
    }
  }

  async function submit() {
    const id = agentId;
    if (id === null || busy) return;
    busy = true;
    purpose.update({ error: null });
    draw();
    try {
      if (wallet.get().status === 'wrongNetwork') await wallet.switchNetwork();
      await wallet.signIn();
      const saved = await api('/api/starter-requests', {
        method: 'POST',
        body: { agentId: String(id), purpose: purpose.input.value.trim() },
      });
      if (id === agentId) ({ request } = saved);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) wallet.sessionLost();
        purpose.update({ error: error.message });
      } else await tellProblem(error);
    } finally {
      busy = false;
      draw();
    }
  }

  wallet.subscribe(
    ({ status }) => status,
    () => agentId !== null && void load(agentId),
  );
  draw();
  return {
    element,
    update({ agent }) {
      const next = agent?.id ?? null;
      if (next !== agentId) {
        agentId = next;
        request = null;
        asked = '';
        draw();
      }
      if (agentId !== null) void load(agentId);
    },
  };
}
