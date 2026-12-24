import { $, h } from '../lib/dom.js';
import { empty } from '../ui/empty.js';
import { keyValue } from '../ui/key-value.js';
import { meter } from '../ui/meter.js';
import { readAgentId } from './agent-id.js';
import { fillSlot, split } from './parts.js';

const id = readAgentId(location.search);
const title = $('#agent-title');

if (id === null) {
  fillSlot(
    'agent',
    empty({
      title: 'No agent chosen',
      text: 'Pick an agent on the board to see its record.',
      action: { label: 'Open the board', href: '/board' },
    }).element,
  );
} else {
  if (title) title.textContent = `Agent ${id}`;
  document.title = `Agent ${id} | Cluzn`;
  const facts = keyValue({
    rows: ['Name', 'Owner', 'Wallet', 'Member since'].map((label) => ({ label, value: null })),
  });
  const record = h(
    'div',
    { class: 'flow' },
    meter({ label: 'Score', value: null, max: 1000n }).element,
    empty({
      title: 'No record to show',
      text: 'The registry has not been deployed, so there are no agents and no loans to look up.',
      action: { label: 'Open the board', href: '/board' },
    }).element,
  );
  fillSlot('agent', split(record, facts.element));
}
