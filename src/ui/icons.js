// Drawn on a 16 px grid with square ends, like cuts in sheet metal.
import { svg } from '../lib/dom.js';

/** @param {...Node} shapes */
const icon = (...shapes) =>
  svg(
    'svg',
    {
      class: 'icon',
      viewBox: '0 0 16 16',
      width: 16,
      height: 16,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.5,
      'aria-hidden': 'true',
    },
    ...shapes,
  );

/** @param {string} d @param {Record<string, any>} [props] */
const line = (d, props) => svg('path', { d, ...props });
const solid = { fill: 'currentColor', stroke: 'none' };

export const icons = {
  copy: () => icon(line('M5.5 5.5h8v8h-8z'), line('M10.5 5.5v-3h-8v8h3')),
  external: () => icon(line('M6.5 3.5h-4v10h10v-4'), line('M9 2.5h4.5V7M13.5 2.5 7 9')),
  check: () => icon(line('m2.5 8.5 3.5 3.5 7.5-8')),
  cross: () => icon(line('m3.5 3.5 9 9m0-9-9 9')),
  up: () => icon(line('M8 4 13 11H3z', solid)),
  down: () => icon(line('M8 12 3 5h10z', solid)),
  sort: () => icon(line('M8 2 11.5 6.5h-7zM8 14 4.5 9.5h7z', solid)),
  info: () => icon(line('M2.25 2.25h11.5v11.5H2.25z'), line('M8 7.25v4M8 4.5v1.25')),
  warn: () => icon(line('M8 1.75 14.75 14H1.25z'), line('M8 6v4M8 11v1.25')),
  bad: () =>
    icon(
      line('M5.25 1.75h5.5l3.5 3.5v5.5l-3.5 3.5h-5.5l-3.5-3.5v-5.5z'),
      line('m5.75 5.75 4.5 4.5m0-4.5-4.5 4.5'),
    ),

  // One outline per line status, so that they differ without colour.
  requested: () => icon(line('M2.75 2.75h10.5v10.5H2.75z'), line('M8 5v3.25l2 1.5')),
  running: () => icon(line('M2.75 2.75h10.5v10.5H2.75z'), line('M6.25 5 11 8l-4.75 3z', solid)),
  open: () => icon(line('M2.75 2.75h10.5v10.5H2.75z')),
  drawn: () => icon(line('M2.75 2.75h10.5v10.5H2.75z'), line('M2.75 8h10.5v5.25H2.75z', solid)),
  dueSoon: () => icon(line('M8 1.75 14.25 8 8 14.25 1.75 8z'), line('M8 5v3.25l2 1.5')),
  grace: () => icon(line('M8 1.75 14.25 13.75H1.75z'), line('M8 6v3l2 1.25')),
  late: () => icon(line('M8 1 15 14.5H1z', solid)),
  defaulted: () => icon(line('M2 2h7L6 7l2 7H2zM11.5 2H14v12h-3.5L8.5 7z', solid)),
  closed: () =>
    icon(
      line('M2 2h12v12H2z', solid),
      line('m4.75 8.25 2.25 2.25 4.25-4.75', { stroke: 'var(--ink-950)' }),
    ),
};
