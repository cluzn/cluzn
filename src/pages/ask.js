import '../scenes/scene.css';
import './ask.css';
import { $, h } from '../lib/dom.js';
import { takeQuestion } from '../lib/question.js';
import { mountScene } from '../scenes/mount.js';
import { button } from '../ui/button.js';
import { field } from '../ui/field.js';
import { notice } from '../ui/notice.js';
import { fillSlot } from './parts.js';

const question = field({
  label: 'Your question',
  hint: 'Do not write private keys or passwords here.',
  rows: 3,
  value: takeQuestion(),
  attributes: { maxlength: 2000 },
});
// Pressing one only writes it into the field, so that it can be changed before it is sent.
const examples = [
  'What does a default cost the sponsor?',
  'How is the score counted?',
  'When can I withdraw what I lent?',
].map((text) =>
  h(
    'li',
    null,
    h(
      'button',
      {
        type: 'button',
        class: 'example',
        onClick() {
          question.input.value = text;
          question.input.focus();
        },
      },
      text,
    ),
  ),
);

fillSlot(
  'ask',
  h(
    'form',
    { class: 'ask flow', onSubmit: (/** @type {Event} */ event) => event.preventDefault() },
    h(
      'div',
      null,
      h('h2', { class: 'heading' }, 'You could ask'),
      h('ul', { role: 'list' }, examples),
    ),
    question.element,
    h(
      'div',
      null,
      button({ label: 'Ask', kind: 'primary', size: 52, disabled: true, type: 'submit' }).element,
    ),
    notice({
      title: 'The assistant is not running yet',
      text: 'Until it is, the documentation answers these three questions.',
      action: button({ label: 'Read the docs', href: '/docs', size: 36 }).element,
    }).element,
  ),
);

/** How hard the mind works while there is no answer to follow. */
const REST = 0.35;
const side = $('[data-ask-side]');
const canvas = /** @type {HTMLCanvasElement | null} */ ($('[data-mind]'));
if (side && canvas) {
  mountScene(
    side,
    canvas,
    async () => {
      const { createMind } = await import('../scenes/mind.js');
      return createMind;
    },
    { settings: () => ({}), onStart: (mind) => mind.setEnergy(REST) },
  );
}
