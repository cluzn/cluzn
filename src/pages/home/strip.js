import { transactionLink } from '../../config/chain.js';
import { $, h } from '../../lib/dom.js';
import { ApiError, api } from '../../lib/http.js';
import { pulse } from '../../lib/pulse.js';
import { describeEvent } from './events.js';

const PIXELS_PER_SECOND = 36;
const REFRESH = 30_000;
const BETWEEN_PULSES = 900;
const MOST_PULSES = 5;

export async function setupStrip() {
  const strip = $('[data-strip]');
  if (!strip) return;
  /** @type {{ text: string, link: string }[]} */
  let events;
  let deployed = true;
  try {
    const answer = await api('/api/public/events');
    events = readEvents(answer);
    deployed = answer?.deployed !== false;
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
  // Reaching a link by keyboard scrolls the row to it. That has to be undone before it moves again.
  strip.addEventListener('focusout', () => {
    strip.scrollLeft = 0;
  });

  // Before the contracts are deployed nothing can happen, and asking would keep the database awake.
  if (!deployed) return;

  const seen = new Set(events.map(({ link }) => link));
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const latest = readEvents(await api('/api/public/events'));
      const fresh = latest.filter(({ link }) => !seen.has(link));
      if (fresh.length === 0) return;
      for (const { link } of fresh) seen.add(link);
      // Someone who is on one of the links keeps the row as it is until the next round.
      if (!strip.contains(document.activeElement)) run(strip, latest);
      for (let i = 0; i < Math.min(fresh.length, MOST_PULSES); i += 1) {
        setTimeout(pulse, i * BETWEEN_PULSES);
      }
    } catch (error) {
      console.warn('The latest events could not be refreshed', error);
    }
  }, REFRESH);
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
}
