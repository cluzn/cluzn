// "Why this score": the rules of the contract with the points this agent has for each.
import { scoreParts } from '../../domain/score.js';
import { h } from '../../lib/dom.js';
import { formatUsdg } from '../../lib/money.js';
import { notice } from '../../ui/notice.js';

/** @typedef {import('./record.js').AgentRecord} AgentRecord */

/** The score to show. The contract always wins. @param {AgentRecord} agent */
export const shownScore = ({ chainScore, score }) => chainScore ?? score;

/** @param {number} count @param {string} word */
const some = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Each rule, what the record says about it, and its points. @param {AgentRecord['record']} record */
export function rulesOf(record) {
  const parts = scoreParts(record);
  return {
    total: parts.score,
    rules: [
      {
        rule: '20 points for each loan that counts, up to 400',
        found: some(record.repaid, 'loan'),
        points: `+${parts.loans}`,
      },
      {
        rule: '1 point for each full USDG repaid in them, up to 300',
        found: formatUsdg(record.volume),
        points: `+${parts.dollars}`,
      },
      {
        rule: '30 points for each loan on time in a row, up to 300',
        found: `${record.streak} in a row`,
        points: `+${parts.streak}`,
      },
      {
        rule: '25 points off for each late loan, never below zero',
        found: `${record.late} late`,
        points: parts.late === 0 ? '0' : `−${parts.late}`,
      },
      {
        rule: 'Cut in half for each default',
        found: some(record.defaults, 'default'),
        points: parts.halvings === 0 ? 'No cut' : `÷${2 ** parts.halvings}`,
      },
    ],
  };
}

/** What the comparison with the contract gave. @param {AgentRecord} agent @param {number} ours */
function compared({ chainScore }, ours) {
  if (chainScore === null) {
    return h(
      'p',
      { class: 'dim' },
      'The score contract did not answer just now, so this could not be compared with it.',
    );
  }
  if (chainScore === ours) {
    return h(
      'p',
      { class: 'dim' },
      `Checked just now: the score contract also says ${chainScore}.`,
    );
  }
  return notice({
    tone: 'warn',
    title: `The score contract says ${chainScore}`,
    text: `These rules add up to ${ours}. Our copy of the chain is a few minutes behind, or wrong. The contract decides, so this page shows its number.`,
  }).element;
}

/** @param {AgentRecord} agent */
export function whyThisScore(agent) {
  const { rules, total } = rulesOf(agent.record);
  return h(
    'div',
    { class: 'flow' },
    h(
      'table',
      { class: 'why' },
      h('caption', { class: 'visually-hidden' }, 'Points for each rule'),
      h(
        'thead',
        { class: 'visually-hidden' },
        h(
          'tr',
          null,
          ['Rule', 'Record', 'Points'].map((text) => h('th', { scope: 'col' }, text)),
        ),
      ),
      h(
        'tbody',
        null,
        rules.map(({ rule, found, points }) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, rule),
            h('td', { class: 'dim numeric' }, found),
            h('td', { class: 'why-points mono' }, points),
          ),
        ),
      ),
      h(
        'tfoot',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'row' }, 'Score'),
          h('td', null),
          h('td', { class: 'why-points mono' }, total),
        ),
      ),
    ),
    compared(agent, total),
    h(
      'p',
      { class: 'dim' },
      'A loan counts when it is at least 1 USDG and was open for at least 24 hours.',
    ),
  );
}
