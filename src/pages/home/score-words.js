import { MAX_SCORE, scoreParts } from '../../domain/score.js';

/** @typedef {import('../../domain/score.js').ScoreRecord} ScoreRecord */

/** @param {number} points */
const signed = (points) => (points < 0 ? `−${-points}` : `+${points}`);
/** @param {number} times */
const halved = (times) => (times === 1 ? 'halved' : `halved ${times} times`);

/**
 * Which rules moved the score between two records, in one or two sentences.
 *
 * @param {ScoreRecord} before
 * @param {ScoreRecord} after
 */
export function explainChange(before, after) {
  const [a, b] = [scoreParts(before), scoreParts(after)];
  const parts = [
    [b.loans - a.loans, 'for a loan repaid'],
    [b.dollars - a.dollars, 'for the dollars'],
    [b.streak - a.streak, b.streak < a.streak ? 'for the streak that ended' : 'for the streak'],
    [a.late - b.late, 'for being late'],
  ]
    .filter(([points]) => points !== 0)
    .map(([points, why]) => `${signed(Number(points))} ${why}`);
  const text = parts.length > 0 ? `${parts.join(', ')}.` : '';

  if (after.defaults > before.defaults) {
    return `${text ? `${text} Then` : 'Every default means'} the score is halved.`;
  }
  if (b.score === MAX_SCORE && a.score === MAX_SCORE) return 'Every rule is already at its most.';
  if (b.halvings > 0)
    return `${text} The sum is ${halved(b.halvings)} for the default${b.halvings === 1 ? '' : 's'}.`;
  return text;
}
