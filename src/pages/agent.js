import { $ } from '../lib/dom.js';

/**
 * Agent ids are whole numbers from the registry. Anything else in the address is ignored.
 *
 * @param {string} search
 */
export function readAgentId(search) {
  const id = new URLSearchParams(search).get('id') ?? '';
  return /^[1-9]\d{0,77}$/.test(id) ? BigInt(id) : null;
}

const id = readAgentId(location.search);
const title = $('#agent-title');
const note = $('#agent-note');
if (id !== null && title && note) {
  title.textContent = `Agent ${id}`;
  document.title = `Agent ${id} | Cluzn`;
  note.textContent = 'Its record will appear here once the contracts are deployed.';
}
