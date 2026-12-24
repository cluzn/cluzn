import { transactionLink } from '../../config/chain.js';
import { $, h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { describeEvent } from './events.js';

const PIXELS_PER_SECOND = 36;

export async function setupStrip() {
  const strip = $('[data-strip]');
  if (!strip) return;
  /** @type {{ text: string, link: string }[]} */
  let events;
  try {
    events = readEvents(await api('/api/public/events'));
  } catch (error) {
    // Without this address there is nothing to report yet, which is what the page already says.
    if (error instanceof ApiError && error.status === 404) return;
    console.warn('The latest events could not be loaded', error);
    strip.replaceChildren(
      h('p', { class: 'strip-still' }, 'The latest events could not be loaded.'),
    );
    return;
  }
  if (events.length > 0) run(strip, events);
}

/** @param {any} answer */
export function readEvents(answer) {
  const list = Array.isArray(answer?.events) ? answer.events : [];
  return list.flatMap((/** @type {import('./events.js').PublicEvent} */ event) => {
    const text = event ? describeEvent(event) : null;
    return text ? [{ text, link: transactionLink(event.txHash) }] : [];
  });
}

/** @param {HTMLElement} strip @param {{ text: string, link: string }[]} events */
function run(strip, events) {
  const list = (/** @type {boolean} */ copy) =>
    h(
      'ul',
      { class: 'strip-list', role: 'list', 'aria-hidden': copy ? 'true' : null, inert: copy },
      events.map(({ text, link }) =>
        h('li', null, h('a', { href: link, rel: 'noreferrer' }, text)),
      ),
    );
  const first = list(false);
  const track = h('div', { class: 'strip-track' }, first);
  strip.replaceChildren(track);
  // Enough copies to fill the row, plus the one that follows when the first has left.
  const width = first.offsetWidth;
  const copies = width > 0 ? Math.ceil(window.innerWidth / width) : 0;
  for (let i = 0; i < copies; i += 1) track.append(list(true));
  track.style.setProperty('--strip-way', `${-width}px`);
  track.style.setProperty('--strip-time', `${width / PIXELS_PER_SECOND}s`);
  // Reaching a link by keyboard scrolls the row to it. That has to be undone before it moves again.
  strip.addEventListener('focusout', () => {
    strip.scrollLeft = 0;
  });
}
