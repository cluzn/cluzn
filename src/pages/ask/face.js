// The mind and the voice show what the assistant is doing: silent at rest, humming low while it looks
// things up, and speaking at the pace of the words that arrive.
import { mountScene } from '../../scenes/mount.js';

/** @typedef {'rest' | 'work' | 'speak'} Mood */

/** How hard the mind works. */
const REST = 0.35;
const WORK = 0.7;
const BEAT = 80;
/** What is left of the loudness of a word after one beat. */
const FADE = 0.82;

/** @param {{ side: HTMLElement, mind: HTMLCanvasElement, voice: HTMLCanvasElement }} places */
export function createFace({ side, mind, voice }) {
  let mood = /** @type {Mood} */ ('rest');
  /** 0..1, jumps with every word and fades until the next one. */
  let loud = 0;
  /** The same, but slow: the mind has no use for single words. */
  let pace = 0;
  let timer = 0;
  /** @type {{ setLevel(level: number | null): void } | null} */
  let speaker = null;

  const scene = mountScene(
    side,
    mind,
    async () => {
      const { createMind } = await import('../../scenes/mind.js');
      return createMind;
    },
    { settings: () => ({}), onStart: (engine) => engine.setEnergy(mood === 'rest' ? REST : WORK) },
  );
  import('../../engine/voice.js')
    .then(({ createVoice }) => {
      speaker = createVoice(voice);
      speaker.setLevel(0);
    })
    .catch((error) => console.warn('The voice could not be loaded', error));

  const beat = () => {
    loud *= FADE;
    pace += (loud - pace) * 0.12;
    const hum = 0.14 + 0.07 * Math.sin(performance.now() / 420);
    speaker?.setLevel(mood === 'speak' ? Math.max(loud, 0.06) : mood === 'work' ? hum : loud);
    scene.engine?.setEnergy(
      mood === 'speak' ? 0.5 + 0.5 * Math.min(pace * 1.6, 1) : mood === 'work' ? WORK : REST,
    );
    if (mood === 'rest' && loud < 0.02) {
      speaker?.setLevel(0);
      clearInterval(timer);
      timer = 0;
    }
  };
  /** @param {Mood} next */
  const become = (next) => {
    mood = next;
    // At rest nothing runs that nobody can see.
    if (!timer) timer = window.setInterval(beat, BEAT);
  };

  return {
    rest: () => become('rest'),
    work: () => become('work'),
    /** @param {string} text the words that just arrived */
    speak(text) {
      become('speak');
      loud = Math.min(1, Math.max(loud, 0.4) + Math.min(text.trim().length, 12) / 20);
    },
  };
}
