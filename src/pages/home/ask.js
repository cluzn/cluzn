import { $, $$, h } from '../../lib/dom.js';
import { passQuestion } from '../../lib/question.js';
import { mountScene } from '../../scenes/mount.js';
import { button } from '../../ui/button.js';
import { field } from '../../ui/field.js';
import { whenNear } from './near.js';
import { REACH, fitBetween } from './place.js';

/** How hard the mind works while nobody asks. */
const REST = 0.35;
/** Beside the words, a little to the right of the place in the design, where the open brain would
 * touch the title. @type {import('./place.js').Place} */
const BESIDE = { center: [0.38, 0.02], zoom: 0.94 };

export function setupAsk() {
  const section = $('[data-ask]');
  const form = $('[data-ask-form]');
  const voice = /** @type {HTMLCanvasElement | null} */ ($('[data-ask-voice]'));
  const canvas = /** @type {HTMLCanvasElement | null} */ ($('[data-mind]'));
  const words = $('[data-ask-words]');
  if (!section || !form || !voice || !canvas || !words) return;
  const narrow = window.matchMedia('(max-width: 899px)');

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

  /** On phones the mind floats under the questions. @returns {import('./place.js').Place} */
  const place = () => {
    if (!narrow.matches) return BESIDE;
    const height = words.parentElement?.offsetHeight ?? window.innerHeight;
    const from = words.offsetTop + words.offsetHeight;
    return fitBetween({ height, from, to: height }, REACH.mind, { most: 0.95 });
  };
  const mind = mountScene(
    section,
    canvas,
    async () => {
      const { createMind } = await import('../../scenes/mind.js');
      await document.fonts.ready;
      return createMind;
    },
    { settings: place },
  );
  /** @type {{ level(): number } | null} */
  let speaker = null;
  let timer = 0;
  // The mind thinks as hard as the voice speaks. The scene smooths this, so a few times a second do.
  const think = () => mind.engine?.setEnergy(REST + (speaker?.level() ?? 0) * (1 - REST));
  whenNear(section, {
    async enter() {
      clearInterval(timer);
      timer = window.setInterval(think, 120);
      if (speaker) return;
      try {
        const { createVoice } = await import('../../engine/voice.js');
        speaker ??= createVoice(voice, { focus: 0.67 });
      } catch (error) {
        console.warn('The voice could not be loaded', error);
      }
    },
    leave: () => clearInterval(timer),
  });
}
