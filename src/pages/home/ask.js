import { $, $$, h } from '../../lib/dom.js';
import { passQuestion } from '../../lib/question.js';
import { button } from '../../ui/button.js';
import { field } from '../../ui/field.js';
import { engineSlot } from './engine-slot.js';
import { whenNear } from './near.js';

export function setupAsk() {
  const section = $('[data-ask]');
  const form = $('[data-ask-form]');
  const voice = $('[data-ask-voice]');
  if (!section || !form || !voice) return;

  const question = field({
    label: 'Your question',
    attributes: { maxlength: 2000, autocomplete: 'off', enterkeyhint: 'go' },
    onInput: () => question.update({ error: null }),
  });
  question.box.append(button({ label: 'Ask', kind: 'primary', type: 'submit' }).element);
  form.replaceChildren(question.element);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = question.input.value.trim();
    if (text === '') {
      question.update({ error: 'Write a question first.' });
      question.input.focus();
      return;
    }
    passQuestion(text);
    window.location.assign('/ask');
  });
  for (const example of $$('[data-ask-example]', section)) {
    const text = example.textContent ?? '';
    // Only written into the field, so that it can be changed before it is sent.
    const use = () => {
      question.input.value = text;
      question.update({ error: null });
      question.input.focus();
    };
    example.replaceChildren(h('button', { type: 'button', onClick: use }, text));
  }

  whenNear(section, {
    async enter() {
      try {
        const { createVoice } = await import('../../engine/voice.js');
        engineSlot(voice, (canvas) => createVoice(canvas, { focus: 0.5 })).start();
      } catch (error) {
        console.warn('The voice could not be loaded', error);
      }
    },
  });
}
