// The search field above the menu. The list of all parts is fetched once, when somebody wants to search.
import { h } from '../../lib/dom.js';
import { api } from '../../lib/http.js';
import { field } from '../../ui/field.js';
import { findParts } from './find.js';

export function createSearch() {
  /** @type {Promise<import('./find.js').Part[]> | null} */
  let loading = null;
  const load = () => {
    loading ??= api('/docs/search.json').catch((error) => {
      loading = null;
      throw error;
    });
    return loading;
  };

  const results = h('ul', { class: 'docs-results', role: 'list' });
  const state = h('p', { class: 'small dim', role: 'status' });
  const search = field({
    label: 'Search the docs',
    attributes: { type: 'search', autocomplete: 'off', enterkeyhint: 'search' },
    onInput: () => void show(),
  });
  search.input.addEventListener('focus', () => {
    // A failure is told when somebody really types.
    load().catch(() => {});
  });
  search.element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || search.input.value === '') return;
    event.preventDefault();
    search.input.value = '';
    void show();
  });
  const element = h(
    'search',
    { class: 'docs-search' },
    search.element,
    state,
    results,
  );

  async function show() {
    const question = search.input.value;
    if (question.trim() === '') {
      results.replaceChildren();
      state.textContent = '';
      return;
    }
    try {
      const found = findParts(await load(), question);
      if (search.input.value !== question) return;
      state.textContent =
        found.length === 0
          ? 'Nothing fits. Try another word.'
          : `${found.length} ${found.length === 1 ? 'place' : 'places'}`;
      results.replaceChildren(
        ...found.map(({ address, page, title, excerpt }) =>
          h(
            'li',
            null,
            h('a', { href: address }, title === page ? title : `${page}: ${title}`),
            h('p', { class: 'small dim' }, excerpt),
          ),
        ),
      );
    } catch (error) {
      results.replaceChildren();
      state.textContent = `The search does not work right now. ${/** @type {Error} */ (error).message}`;
    }
  }
  return { element };
}
