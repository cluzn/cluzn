// The saved conversations of somebody who is signed in.
import { h } from '../../lib/dom.js';
import { api } from '../../lib/http.js';
import { relativeTime } from '../../lib/time.js';
import { button } from '../../ui/button.js';
import { dialog } from '../../ui/dialog.js';
import { toast } from '../../ui/toast.js';

/** @typedef {{ id: string, title: string, updatedAt: string }} Thread */

/** @param {{ onOpen: (id: string) => void, onDeleted: (id: string) => void }} options */
export function createThreads({ onOpen, onDeleted }) {
  const list = h('ul', { class: 'threads', role: 'list' });
  const problem = h('p', { class: 'small dim', hidden: true });
  const element = h(
    'section',
    { class: 'ask-threads', hidden: true },
    h('h2', { class: 'heading' }, 'Your conversations'),
    list,
    problem,
  );
  let turn = 0;

  /** @param {Thread} thread */
  function askToDelete({ id, title }) {
    const go = button({ label: 'Delete conversation', kind: 'danger', size: 52, onClick: remove });
    const keep = button({ label: 'Keep it', kind: 'quiet', size: 52, onClick: () => box.close() });
    const box = dialog({
      title: 'Delete conversation',
      content: [
        h('p', null, h('bdi', null, title)),
        h('p', { class: 'dim' }, 'Its questions and answers are deleted for good.'),
      ],
      actions: [go.element, keep.element],
      onClose: () => box.element.remove(),
    });
    async function remove() {
      go.update({ busy: 'Deleting' });
      try {
        await api(`/api/ai/threads/${id}`, { method: 'DELETE' });
        toast({ tone: 'done', text: 'Conversation deleted' });
        onDeleted(id);
        box.close();
        await refresh();
      } catch (error) {
        go.update({ busy: null });
        toast({ tone: 'bad', text: /** @type {Error} */ (error).message });
      }
    }
    box.open();
  }

  async function refresh() {
    turn += 1;
    const mine = turn;
    try {
      /** @type {{ threads: Thread[] }} */
      const { threads } = await api('/api/ai/threads');
      if (mine !== turn) return;
      element.hidden = threads.length === 0;
      problem.hidden = true;
      list.replaceChildren(
        ...threads.map((thread) =>
          h(
            'li',
            null,
            h(
              'button',
              { type: 'button', class: 'thread-open', onClick: () => onOpen(thread.id) },
              h('bdi', null, thread.title),
              h('span', { class: 'small dim' }, relativeTime(Date.parse(thread.updatedAt))),
            ),
            button({ label: 'Delete', kind: 'quiet', size: 36, onClick: () => askToDelete(thread) })
              .element,
          ),
        ),
      );
    } catch (error) {
      if (mine !== turn) return;
      element.hidden = false;
      problem.textContent = `Your conversations could not be loaded. ${/** @type {Error} */ (error).message}`;
      problem.hidden = false;
    }
  }

  return {
    element,
    refresh,
    /** After signing out nothing of it stays on the screen. */
    clear() {
      turn += 1;
      list.replaceChildren();
      element.hidden = true;
    },
  };
}
