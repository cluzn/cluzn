import './status/status.css';
import { h } from '../lib/dom.js';
import { ApiError, api } from '../lib/http.js';
import { formatDate } from '../lib/time.js';
import { address } from '../ui/address.js';
import { button } from '../ui/button.js';
import { empty } from '../ui/empty.js';
import { allServices, readContracts, readServices } from './status/services.js';
import { fillSlot } from './parts.js';

/** @typedef {import('./status/services.js').Service} Service */

const list = h('ul', { class: 'services', role: 'list' });
const checked = h('p', { class: 'dim numeric', role: 'status' });
const again = button({
  label: 'Check again',
  busyLabels: ['Checking'],
  onClick: () => void check(),
});
const contracts = h('div', { class: 'flow' });

/** @param {string} word */
const mark = (word) => h('span', { class: 'service', 'data-word': word }, word);

/** @param {Service[]} services */
const show = (services) =>
  list.replaceChildren(
    ...services.map(({ name, job, word, detail }) =>
      h(
        'li',
        null,
        h('p', { class: 'services-name' }, name),
        mark(word),
        h('p', { class: 'dim numeric' }, detail || job),
      ),
    ),
  );

/** @param {ReturnType<typeof readContracts>} rows */
function showContracts(rows) {
  contracts.replaceChildren(
    rows.length === 0
      ? empty({
          title: 'No contract to show',
          text: 'Either none is deployed on this network yet, or the chain did not answer.',
        }).element
      : h(
          'ul',
          { class: 'services', role: 'list' },
          rows.map((row) =>
            h(
              'li',
              null,
              h('p', { class: 'services-name' }, row.name),
              mark(row.word),
              h(
                'p',
                { class: 'services-address' },
                address({ value: row.address }).element,
                row.note && h('span', { class: 'dim' }, row.note),
              ),
            ),
          ),
        ),
  );
}

async function check() {
  again.update({ busy: 'Checking' });
  try {
    const answer = await api('/api/public/status');
    show(readServices(answer));
    showContracts(readContracts(answer));
    checked.textContent = `Checked ${formatDate(Date.parse(answer.time))}`;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    show(allServices('Down', 'Not known'));
    showContracts([]);
    checked.textContent = error.message;
  } finally {
    again.update({ busy: null });
  }
}

show(allServices('Checking', 'Checking'));
fillSlot('services', list, h('div', { class: 'services-foot' }, checked, again.element));
fillSlot('contracts', contracts);
void check();
