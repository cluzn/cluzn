// Where a scene stands, so that nothing in it ever covers words. The scenes take a centre from -1 to 1
// and a zoom. How far each one reaches from its centre was measured with its parts wide open.

/** @typedef {{ center: [number, number], zoom: number }} Place */
/**
 * @typedef {object} Reach in shares of the canvas height at zoom 1
 * @property {number} up
 * @property {number} down
 */

/** @type {Record<'agents' | 'mind', Reach>} for tall, narrow canvases */
export const REACH = {
  agents: { up: 0.45, down: 0.39 },
  mind: { up: 0.37, down: 0.3 },
};

const FOV = 26;
/** Steps, so that a window that changes by a few pixels does not start the scene again. */
const STEP = 0.05;

/**
 * Fits a scene between two edges, never larger than it was meant to be.
 *
 * @param {{ height: number, from: number, to: number }} room height of the canvas, and the free part of it
 * @param {Reach} reach
 * @param {{ x?: number, most: number, least?: number }} options
 * @returns {Place}
 */
export function fitBetween({ height, from, to }, { up, down }, { x = 0, most, least = 0.4 }) {
  const free = Math.max(to - from, 0);
  const exact = free / (height * (up + down));
  const zoom = Math.min(Math.max(Math.floor(exact / STEP + 1e-6) * STEP, least), most);
  // The space that is left over is shared, so the scene stands in the middle of the free part.
  const spare = Math.max(free - height * (up + down) * zoom, 0);
  const middle = from + spare / 2 + height * up * zoom;
  return {
    center: [x, Number((1 - (2 * middle) / height).toFixed(3))],
    zoom: Number(zoom.toFixed(2)),
  };
}

/**
 * How far the four stations and their names reach. The camera of that scene steps back on narrow
 * canvases, and there the stations stand above and below the agent instead of beside it.
 *
 * @param {number} aspect
 * @returns {Reach}
 */
export function networkReach(aspect) {
  const narrow = aspect < 0.9;
  const far = narrow ? 28.5 : Math.max(16.4, 27.5 / aspect);
  const unit = 1 / (2 * Math.tan((FOV / 2) * (Math.PI / 180)) * far);
  const [up, down] = narrow ? [6.7, 6.5] : [3.5, 4.2];
  return { up: up * unit, down: down * unit };
}
