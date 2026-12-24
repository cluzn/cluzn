import { $, $$, svg } from '../../lib/dom.js';
import { dotState, phaseAt, routeDots } from './route.js';
import { scrub } from './scrub.js';

const DOT = 6;
/** Which places a phase is about. */
const PLACES = [
  ['backer'],
  ['backer', 'pool'],
  ['lenders', 'pool', 'agent'],
  ['agent', 'pool', 'lenders'],
  ['pool', 'score'],
  ['backer', 'pool'],
];

/** @param {string} id @param {string} label @param {number} x @param {number} y @param {number} width @param {number} height */
const place = (id, label, x, y, width, height) =>
  svg(
    'g',
    { class: 'loan-place', 'data-place': id },
    svg('path', {
      d: `M${x} ${y}h${width - 12}l12 12v${height - 12}h${-width}z`,
      'vector-effect': 'non-scaling-stroke',
    }),
    svg('text', { x: x + 16, y: y + 34 }, label),
  );

export function setupLoan() {
  const section = $('[data-loan]');
  const stage = $('[data-loan-stage]');
  const host = $('[data-loan-drawing]');
  if (!section || !stage || !host) return;
  const steps = $$('.loan-steps > li', section);
  // The same condition as in loan.css.
  const pinned = window.matchMedia(
    '(min-width: 960px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)',
  );

  const dots = routeDots().map((dot) => ({
    dot,
    element: svg('rect', { x: dot.x - DOT / 2, y: dot.y - DOT / 2, width: DOT, height: DOT }),
  }));
  const places = [
    place('score', 'Score', 246, 44, 148, 56),
    place('lenders', 'Lenders', 0, 254, 120, 56),
    place('pool', 'Pool', 252, 232, 136, 108),
    place('agent', 'Agent', 520, 254, 120, 56),
    place('backer', 'Backer', 246, 484, 148, 86),
  ];
  host.replaceChildren(
    svg(
      'svg',
      { class: 'loan-map', viewBox: '-2 40 644 534', 'aria-hidden': 'true' },
      places,
      dots.map(({ element }) => element),
    ),
  );

  /** @param {number} progress */
  const draw = (progress) => {
    const moment = phaseAt(progress);
    for (const { dot, element } of dots) element.dataset.state = dotState(dot, moment);
    for (const element of places) {
      element.classList.toggle(
        'is-lit',
        PLACES[moment.phase].includes(element.dataset.place ?? ''),
      );
    }
    for (const [i, step] of steps.entries())
      step.dataset.state = i === moment.phase ? 'now' : 'rest';
  };

  /** @type {(() => void) | null} */
  let stop = null;
  const follow = () => {
    stop?.();
    stop = null;
    if (pinned.matches) {
      draw(0);
      stop = scrub(section, stage, draw);
      return;
    }
    // Every step is readable at once, and the drawing shows the whole way of a repaid loan.
    draw(5 / 6 - 0.001);
    for (const step of steps) delete step.dataset.state;
  };
  pinned.addEventListener('change', follow);
  follow();
}
