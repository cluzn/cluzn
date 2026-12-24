// The logo as a flat drawing: the same three blades and gem as in the particle emblem, cut into
// facets that each have one tone.
import { svg } from '../../lib/dom.js';

/** @typedef {[number, number]} Point */

const SIZE = 118;
const APOTHEM = 0.93 * Math.cos(Math.PI / 6);
const HALF = 0.2;
const START = -(APOTHEM - HALF - 0.06);
const END = APOTHEM + 0.4;
/** @type {Point} */
const LIGHT = [-0.51, 0.86];

/** @param {number} sixths @returns {Point} */
const direction = (sixths) => {
  const angle = Math.PI / 2 + (sixths * Math.PI) / 3;
  return [Math.cos(angle), Math.sin(angle)];
};

/** Where two lines meet, each given by its normal and its distance from the centre.
 * @param {Point} a @param {number} atA @param {Point} b @param {number} atB @returns {Point} */
function meet([ax, ay], atA, [bx, by], atB) {
  const d = ax * by - ay * bx;
  return [(atA * by - atB * ay) / d, (ax * atB - bx * atA) / d];
}

/** @param {Point} point @returns {Point} */
const back = ([x, y]) => [-x, -y];

/** The brighter an edge looks towards the light, the lower the number, from 0 to 4.
 * @param {Point} normal */
export const toneOf = ([x, y]) => {
  const lit = x * LIGHT[0] + y * LIGHT[1];
  return lit > 0.7 ? 0 : lit > 0.2 ? 1 : lit > -0.3 ? 2 : lit > -0.8 ? 3 : 4;
};

/** The six facets of one blade. @param {number} turn 0, 1 or 2 thirds of a circle */
export function bladeFacets(turn) {
  const [before, a, b, after] = [-0.5, 0.5, 1.5, 2.5].map((k) => direction(k + turn * 2));
  const start = back(before);
  const outer = APOTHEM + HALF;
  const inner = APOTHEM - HALF;
  const corners = [
    meet(a, outer, start, START),
    meet(a, outer, b, outer),
    meet(b, outer, after, END),
    meet(b, inner, after, END),
    meet(b, inner, a, inner),
    meet(a, inner, start, START),
  ];
  // The ridge runs along the middle and stops as far from each end as from the sides.
  const ridge = [
    meet(a, APOTHEM, start, START + HALF),
    meet(a, APOTHEM, b, APOTHEM),
    meet(b, APOTHEM, after, END - HALF),
  ];
  return [
    { points: [corners[0], corners[1], ridge[1], ridge[0]], tone: toneOf(a) },
    { points: [corners[1], corners[2], ridge[2], ridge[1]], tone: toneOf(b) },
    { points: [corners[2], corners[3], ridge[2]], tone: toneOf(after) },
    { points: [corners[3], corners[4], ridge[1], ridge[2]], tone: toneOf(back(b)) },
    { points: [corners[4], corners[5], ridge[0], ridge[1]], tone: toneOf(back(a)) },
    { points: [corners[5], corners[0], ridge[0]], tone: toneOf(back(start)) },
  ];
}

/** @param {Point[]} points */
const toPath = (points) =>
  points.map(([x, y]) => `${(x * SIZE).toFixed(1)},${(-y * SIZE).toFixed(1)}`).join(' ');

/** @param {string} kind @param {Point[]} points @param {number} tone */
const facet = (kind, points, tone) =>
  svg('polygon', { class: `${kind}-${tone}`, points: toPath(points) });

/** Corners of a regular shape. @param {number} count @param {number} radius @returns {Point[]} */
const ring = (count, radius) =>
  Array.from({ length: count }, (_, i) => {
    const angle = Math.PI / 2 + (i * Math.PI * 2) / count;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

/** A band of facets between two rings. @param {string} kind @param {Point[]} outer @param {Point[]} inner */
const band = (kind, outer, inner) =>
  outer.map((corner, i) => {
    const j = (i + 1) % outer.length;
    const [x, y] = [corner[0] + outer[j][0], corner[1] + outer[j][1]];
    const length = Math.hypot(x, y);
    return facet(kind, [corner, outer[j], inner[j], inner[i]], toneOf([x / length, y / length]));
  });

function gem() {
  const outer = ring(6, 0.5);
  const inner = ring(6, 0.29);
  return [
    ...band('gem', outer, inner),
    facet('gem', [inner[0], inner[1], inner[2]], 1),
    facet('gem', [inner[0], inner[2], inner[4]], 2),
    facet('gem', [inner[2], inner[3], inner[4]], 3),
    facet('gem', [inner[4], inner[5], inner[0]], 2),
  ];
}

function coin() {
  const outer = ring(12, 0.5);
  const rim = ring(12, 0.4);
  const mark = ring(6, 0.22);
  return [
    ...band('gold', outer, rim),
    svg('polygon', { class: 'gold-2', points: toPath(rim) }),
    ...band('gold', mark, ring(6, 0.1)),
    svg('polygon', { class: 'gold-4', points: toPath(ring(6, 0.1)) }),
  ];
}

/** A block seen from its corner, for any token that is locked. */
function block() {
  const corners = ring(6, 0.44);
  /** @type {Point} */
  const middle = [0, 0];
  return [
    facet('block', [corners[0], corners[1], middle, corners[5]], 0),
    facet('block', [corners[1], corners[2], corners[3], middle], 1),
    facet('block', [corners[5], middle, corners[3], corners[4]], 2),
  ];
}

/** The whole scene. `data-way` on it decides how the pieces lie. */
export function bladeScene() {
  const piece = (/** @type {string} */ name, /** @type {SVGElement[]} */ parts) =>
    svg('g', { class: `piece piece-${name}` }, parts);
  return svg(
    'svg',
    { class: 'blade-scene', viewBox: '-190 -190 380 380', 'aria-hidden': 'true' },
    piece('gem', gem()),
    piece('coin', coin()),
    piece('block', block()),
    ...['left', 'low', 'right'].map((name, turn) =>
      piece(
        name,
        bladeFacets(turn).map(({ points, tone }) => facet('gold', points, tone)),
      ),
    ),
  );
}
