// The repayment record and its score, rule for rule as in CluznScore.

const USDG = 1_000_000n;
export const MIN_PRINCIPAL = USDG;
export const MIN_HELD = 86_400;
export const MAX_SCORE = 1000;

export const PER_LOAN = 20;
export const MOST_FOR_LOANS = 400;
export const MOST_FOR_DOLLARS = 300;
export const PER_STREAK = 30;
export const MOST_FOR_STREAK = 300;
export const PER_LATE = 25;
const MOST_HALVINGS = 10;

/**
 * @typedef {object} ScoreRecord
 * @property {number} repaid loans that counted
 * @property {number} late
 * @property {number} defaults
 * @property {number} streak counted loans repaid on time in a row
 * @property {bigint} volume principal repaid, base units of USDG
 */

/** @type {Readonly<ScoreRecord>} */
export const EMPTY_RECORD = Object.freeze({
  repaid: 0,
  late: 0,
  defaults: 0,
  streak: 0,
  volume: 0n,
});

/**
 * @param {ScoreRecord} record
 * @param {{ principal: bigint, heldFor: number, onTime: boolean }} loan heldFor in seconds
 * @returns {ScoreRecord}
 */
export function recordRepayment(record, { principal, heldFor, onTime }) {
  const counted = principal >= MIN_PRINCIPAL && heldFor >= MIN_HELD;
  return {
    ...record,
    late: record.late + (onTime ? 0 : 1),
    // A loan too small to count leaves the streak alone, but a late one always ends it.
    streak: onTime ? record.streak + (counted ? 1 : 0) : 0,
    repaid: record.repaid + (counted ? 1 : 0),
    volume: record.volume + (counted ? principal : 0n),
  };
}

/** @param {ScoreRecord} record @returns {ScoreRecord} */
export const recordDefault = (record) => ({
  ...record,
  defaults: record.defaults + 1,
  streak: 0,
});

/** The points of each rule, before and after the halving. @param {ScoreRecord} record */
export function scoreParts({ repaid, late, defaults, streak, volume }) {
  const dollars = volume / USDG;
  const loans = Math.min(repaid * PER_LOAN, MOST_FOR_LOANS);
  const dollarPoints = dollars > BigInt(MOST_FOR_DOLLARS) ? MOST_FOR_DOLLARS : Number(dollars);
  const streakPoints = Math.min(streak * PER_STREAK, MOST_FOR_STREAK);
  const penalty = late * PER_LATE;
  const before = Math.max(loans + dollarPoints + streakPoints - penalty, 0);
  const halvings = Math.min(defaults, MOST_HALVINGS);
  return {
    loans,
    dollars: dollarPoints,
    streak: streakPoints,
    late: penalty,
    before,
    halvings,
    score: before >> halvings,
  };
}

/** 0 to 1000. @param {ScoreRecord} record */
export const scoreOf = (record) => scoreParts(record).score;
