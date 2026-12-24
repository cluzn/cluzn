import { $, $$ } from '../../lib/dom.js';
import { tabs } from '../../ui/tabs.js';
import { bladeScene } from './blades.js';
import { readFacts } from './facts.js';

export function setupWays() {
  const section = $('[data-ways]');
  const place = $('[data-ways-text]');
  const drawing = $('[data-ways-drawing]');
  if (!section || !place || !drawing) return;
  const articles = $$('[data-way]', place);
  const ids = articles.map((article) => article.dataset.way ?? '');
  const scene = bladeScene();
  drawing.replaceChildren(scene);

  let now = 0;
  /** @param {string} id */
  const show = (id) => {
    now = ids.indexOf(id);
    scene.dataset.way = id;
    list?.style.setProperty('--at', String(now));
  };
  const bar = tabs({
    label: 'Ways to a line',
    items: articles.map((article, i) => ({
      id: ids[i],
      label: article.dataset.label ?? '',
      content: article,
    })),
    onChange(id) {
      // Whoever chooses one is reading, so the bar never moves by itself again.
      section.classList.remove('is-playing');
      show(id);
    },
  });
  const list = $('.tab-list', bar.element);
  place.replaceChildren(bar.element);
  show(ids[0]);
  play(section, () => {
    show(ids[(now + 1) % ids.length]);
    bar.update({ value: ids[now] });
  });

  for (const article of articles) fillFacts(article);
}

/**
 * The line that fills on the open tab is the clock: when its animation ends, the next tab opens. So
 * whatever pauses the animation in CSS pauses the clock too, and reduced motion never starts it.
 *
 * @param {HTMLElement} section @param {() => void} next
 */
function play(section, next) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  section.classList.add('is-playing');
  section.addEventListener('animationend', (event) => {
    if (event.animationName === 'ways-clock' && section.classList.contains('is-playing')) next();
  });
  // Also a click on the tab that is already open counts as a choice.
  section.addEventListener('click', () => section.classList.remove('is-playing'));
  new IntersectionObserver(
    ([entry]) => section.classList.toggle('is-away', !entry.isIntersecting),
    { threshold: 0.35 },
  ).observe(section);
}

/** @param {HTMLElement} article */
async function fillFacts(article) {
  try {
    const facts = await readFacts(article.dataset.way ?? '');
    if (!facts) return;
    for (const place of $$('[data-fact]', article)) {
      place.textContent = facts[/** @type {keyof typeof facts} */ (place.dataset.fact)];
    }
  } catch (error) {
    console.warn('The terms could not be read from the chain', error);
    for (const place of $$('[data-fact]', article)) place.textContent = 'Could not be read';
  }
}
