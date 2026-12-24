import { empty } from '../ui/empty.js';
import { notice } from '../ui/notice.js';
import { fillSlot } from './parts.js';

fillSlot(
  'access',
  notice({
    tone: 'warn',
    title: 'Sign-in is not ready',
    text: 'This console will open only for operator wallets. Until then it shows no data and can change nothing.',
  }).element,
);

/** @type {[string, string, string][]} */
const sections = [
  ['requests', 'No requests', 'Agents that ask for a starter line wait here for your decision.'],
  ['jobs', 'No machines to start', 'A machine that a buyer asked for appears here until it runs.'],
  ['prices', 'No proposals', 'New GPU prices wait here until you send them.'],
  ['coverage', 'Nothing to cover', 'This shows how much USDG is free to back new lines.'],
];
for (const [name, title, text] of sections) fillSlot(name, empty({ title, text }).element);
