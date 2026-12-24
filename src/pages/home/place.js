// Where the emblem goes, so that it never touches the words.

// The view of the engine: how large one unit of the emblem is at scale 1, and how far its blades
// reach from the centre, with a little room for the turn and for loose particles.
const ZOOM = 3.45 / 6;
const REACH = 1.36;
const GAP = 28;

/** @param {number} width @param {number} height */
const radiusAtFullScale = (width, height) =>
  (ZOOM * REACH * Math.min(1, (width / height) * 1.05) * height) / 2;

/**
 * @param {{ width: number, height: number, stacked: boolean, text: { right: number, bottom: number } }} hero
 *   stacked: the emblem stands under the words instead of beside them
 * @returns {{ x: number, y: number, scale: number, left: number, top: number, size: number }}
 *   x, y and scale for the engine, left, top and size in pixels for the still picture
 */
export function placeEmblem({ width, height, stacked, text }) {
  const full = radiusAtFullScale(width, height);
  let radius;
  let centerX;
  let centerY;
  if (stacked) {
    const from = text.bottom + GAP;
    const to = height * 0.97;
    radius = Math.max(0, Math.min(full * 0.82, (to - from) / 2, width / 2 - 8));
    centerX = width / 2;
    centerY = Math.min(Math.max(height * 0.64, from + radius), to - radius);
  } else {
    const from = text.right + GAP;
    const to = width - 16;
    radius = Math.max(0, Math.min(full, (to - from) / 2));
    centerX = Math.min(Math.max(width * 0.71, from + radius), to - radius);
    centerY = height * 0.46;
  }
  return {
    x: (centerX / width) * 2 - 1,
    y: 1 - (centerY / height) * 2,
    scale: radius / full,
    left: centerX - radius,
    top: centerY - radius,
    size: radius * 2,
  };
}

/** @param {number} width */
export const particlesFor = (width) => (width >= 1200 ? 400 : width >= 768 ? 300 : 200);
