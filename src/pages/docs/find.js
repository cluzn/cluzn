// The search of the docs, without the page. Every word has to occur, and titles count more than text.

/** @typedef {{ address: string, page: string, title: string, text: string }} Part */

const MOST = 8;
const BEFORE = 40;
const AROUND = 140;

/** @param {string} text */
const simple = (text) => text.toLowerCase();

/** A piece of the text around the first word. @param {string} text @param {string} word */
function excerpt(text, word) {
  const at = Math.max(0, simple(text).indexOf(word));
  const from = at <= BEFORE ? 0 : text.indexOf(' ', at - BEFORE) + 1;
  const piece = text.slice(from, from + AROUND);
  const isWhole = from + AROUND >= text.length;
  return `${from > 0 ? '… ' : ''}${isWhole ? piece : `${piece.slice(0, piece.lastIndexOf(' '))} …`}`;
}

/** @param {readonly Part[]} parts @param {string} question @returns {(Part & { excerpt: string })[]} */
export function findParts(parts, question) {
  const words = simple(question).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return parts
    .map((part) => {
      const [title, page, text] = [part.title, part.page, part.text].map(simple);
      let points = 0;
      for (const word of words) {
        const found =
          (title.includes(word) && 6) || (page.includes(word) && 3) || (text.includes(word) && 1);
        if (!found) return { part, points: 0 };
        // The start of a word is a better sign than its middle: "line" in "line", not in "online".
        points += found + (` ${title} ${text}`.includes(` ${word}`) ? 1 : 0);
      }
      return { part, points };
    })
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, MOST)
    .map(({ part }) => {
      const word = words.find((item) => simple(part.text).includes(item)) ?? words[0];
      return { ...part, excerpt: excerpt(part.text, word) };
    });
}
