// The repayment wall: one stone for each loan that ended, laid from the bottom left. The page draws it as
// SVG and the share image as pixels, from the same numbers.

/** @typedef {'on_time' | 'late' | 'defaulted'} Outcome */
/** @typedef {{ amount: bigint, outcome: Outcome }} Laid */
/** @typedef {{ x: number, y: number, width: number, height: number }} Box y: the top edge */
/** @typedef {[number, number][]} Shape */

/** How many times wider the largest loan is than high. */
const WIDEST = 3.6;
const NARROWEST = 0.8;

/**
 * @template {Laid} T
 * @param {T[]} loans oldest first
 * @param {{ width: number, stone: number, gap: number }} size stone: the height of a row
 * @returns {{ stones: (Box & { loan: T })[], rows: number, height: number }}
 */
export function layWall(loans, { width, stone, gap }) {
  const largest = loans.reduce((most, { amount }) => (amount > most ? amount : most), 1n);
  let [x, row] = [0, 0];
  const placed = loans.map((loan) => {
    // Per mille is fine enough for a picture. The exact amount stands next to it.
    const share = Number((loan.amount * 1000n) / largest) / 1000;
    const wide = Math.max(stone * NARROWEST, Math.round(share * stone * WIDEST));
    const own = Math.min(wide, width);
    if (x > 0 && x + own > width) [x, row] = [0, row + 1];
    const at = { x, row, width: own, loan };
    x += own + gap;
    return at;
  });
  const rows = loans.length === 0 ? 0 : row + 1;
  const height = Math.max(0, rows * (stone + gap) - gap);
  return {
    rows,
    height,
    stones: placed.map(({ row: at, ...rest }) => ({
      ...rest,
      y: height - (at + 1) * (stone + gap) + gap,
      height: stone,
    })),
  };
}

/** A number between 0 and 1 that is always the same for the same stone. @param {number} seed */
const chance = (seed) => {
  const value = Math.sin(seed * 127.1) * 43_758.5453;
  return value - Math.floor(value);
};

/**
 * A stone cut like the bars of the logo: a ridge, four faces that fall away from it, and slanted ends.
 *
 * @param {Box} box
 * @param {number} seed
 * @returns {{ outline: Shape, top: Shape, bottom: Shape, left: Shape, right: Shape }}
 */
export function cutStone({ x, y, width: w, height: h }, seed) {
  const cut = h * 0.24;
  const corner = (/** @type {number} */ n) => cut * (0.7 + 0.6 * chance(seed + n));
  const [tl, br] = [corner(1), corner(2)];
  /** @type {Shape} */
  const outline = [
    [x + tl, y],
    [x + w, y],
    [x + w, y + h - br],
    [x + w - br, y + h],
    [x, y + h],
    [x, y + tl],
  ];
  // The ridge lies a little higher or lower on each stone, so that no two catch the light alike.
  const ridge = y + h * (0.46 + 0.16 * chance(seed + 3));
  const reach = Math.min(h * 0.62, w * 0.42);
  const from = /** @type {[number, number]} */ ([x + reach, ridge]);
  const to = /** @type {[number, number]} */ ([x + w - reach, ridge - h * 0.08]);
  const [a, b, c, d, e, f] = outline;
  return {
    outline,
    top: [a, b, to, from],
    right: [b, c, d, to],
    bottom: [d, e, from, to],
    left: [e, f, a, from],
  };
}

/**
 * What is left where a loan was never repaid: a gap with broken edges, and two splinters on its ground.
 *
 * @param {Box} box
 * @param {number} seed
 * @returns {{ outline: Shape, splinters: Shape[] }}
 */
export function brokenStone({ x, y, width: w, height: h }, seed) {
  const bite = (/** @type {number} */ n) => h * (0.06 + 0.2 * chance(seed + n));
  const steps = [0.2, 0.4, 0.6, 0.8];
  /** @type {Shape} */
  const outline = [
    [x + bite(1), y + 1],
    ...steps.map(
      (t, i) => /** @type {[number, number]} */ ([x + w * t, y + 1 + (i % 2 ? 0 : bite(i + 2))]),
    ),
    [x + w - bite(6), y + 1],
    [x + w - 1, y + h * 0.35],
    [x + w - bite(7), y + h * 0.6],
    [x + w - 1, y + h - 1],
    [x + 1, y + h - 1],
    [x + bite(8), y + h * 0.66],
    [x + 1, y + h * 0.34],
  ];
  const ground = y + h - 1;
  /** @param {number} at @param {number} size @returns {Shape} */
  const splinter = (at, size) => [
    [x + w * at, ground],
    [x + w * at + size * 0.35, ground - size],
    [x + w * at + size * 1.1, ground - size * 0.4],
    [x + w * at + size * 1.3, ground],
  ];
  return { outline, splinters: [splinter(0.24, h * 0.3), splinter(0.56, h * 0.2)] };
}
