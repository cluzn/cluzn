// How the stream of fees splits: which row of dots goes where.

export const ROWS = 20;
/** Rows of empty space between two arms. */
const GAP = 4;
/** The height of the whole drawing, in rows. */
export const HEIGHT = ROWS + 2 * GAP;

/** @typedef {{ arm: number, from: number, to: number }} Lane from and to: middle of the row, in rows */

/**
 * Whole rows for shares that add up to 10,000 basis points. The rows lost by rounding down go to
 * the shares that lost most, and a share above zero always keeps one row.
 *
 * @param {number[]} shares
 */
export function rowsPerArm(shares) {
  const exact = shares.map((bps) => (bps * ROWS) / 10_000);
  const rows = exact.map((value) => (value > 0 ? Math.max(1, Math.floor(value)) : 0));
  const total = () => rows.reduce((sum, value) => sum + value, 0);
  while (total() < ROWS) {
    const missing = exact.map((value, i) => value - rows[i]);
    rows[missing.indexOf(Math.max(...missing))] += 1;
  }
  while (total() > ROWS) rows[rows.indexOf(Math.max(...rows))] -= 1;
  return rows;
}

/** @param {number[]} shares @returns {{ lanes: Lane[], centres: number[] }} centres: 0 to 1 from the top */
export function feeLanes(shares) {
  /** @type {Lane[]} */
  const lanes = [];
  const centres = rowsPerArm(shares).map((count, arm) => {
    const first = lanes.length + arm * GAP;
    for (let i = 0; i < count; i += 1) {
      lanes.push({ arm, from: GAP + lanes.length + 0.5, to: first + i + 0.5 });
    }
    return (first + count / 2) / HEIGHT;
  });
  return { lanes, centres };
}

/** From one row to another, softly. @param {number} t 0 to 1 */
export const bend = (t) => {
  const k = Math.min(Math.max(t, 0), 1);
  return k * k * (3 - 2 * k);
};
