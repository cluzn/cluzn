// The small part of Markdown that an answer needs: paragraphs, lists, bold, code and links to our own
// pages. Everything else stays the text it is, so an answer can never bring HTML, pictures or foreign
// links onto the page. Every piece knows where it stood, because the numbers in it are linked by place.

/** @typedef {{ text: string, start: number, bold?: boolean, code?: boolean, href?: string }} Piece */
/** @typedef {{ kind: 'text' | 'bullets' | 'numbers', lines: Piece[][] }} Block */

const INLINE =
  /\*\*(?<bold>[^*\n]+)\*\*|`(?<code>[^`\n]+)`|\[(?<label>[^\]\n]+)\]\((?<href>[^)\s]*)\)/g;
/** A page of this site. "//" and "/\" would lead to another one. */
const OWN_PAGE = /^\/(?![/\\])[\w\-./?=&#]*$/;

/** @param {string} text @param {number} start @returns {Piece[]} */
function inline(text, start) {
  /** @type {Piece[]} */
  const pieces = [];
  let from = 0;
  const add = (/** @type {number} */ at, /** @type {string} */ words, extra = {}) => {
    if (words !== '') pieces.push({ text: words, start: start + at, ...extra });
  };
  for (const match of text.matchAll(INLINE)) {
    const { bold, code, label, href } = /** @type {Record<string, string>} */ (match.groups);
    add(from, text.slice(from, match.index));
    if (bold !== undefined) add(match.index + 2, bold, { bold: true });
    else if (code !== undefined) add(match.index + 1, code, { code: true });
    else add(match.index + 1, label, OWN_PAGE.test(href) ? { href } : {});
    from = match.index + match[0].length;
  }
  add(from, text.slice(from));
  return pieces;
}

/** @param {string} text @returns {Block[]} */
export function parseMarkdown(text) {
  /** @type {Block[]} */
  const blocks = [];
  let start = 0;
  let isOpen = false;
  for (const line of text.split('\n')) {
    const [mark] = line.match(/^\s*(?:[-*•]|\d{1,2}[.)]|#{1,6})\s+/) ?? [''];
    const words = line.slice(mark.length);
    const sign = mark.trim();
    const kind =
      sign === '' || sign.startsWith('#') ? 'text' : /\d/.test(sign) ? 'numbers' : 'bullets';
    if (line.trim() === '') isOpen = false;
    else {
      const last = blocks.at(-1);
      const pieces = inline(words, start + mark.length);
      if (sign.startsWith('#')) for (const piece of pieces) piece.bold = true;
      // An empty line between two points of a list does not end the list.
      if (last && last.kind === kind && (isOpen || kind !== 'text')) last.lines.push(pieces);
      else blocks.push({ kind, lines: [pieces] });
      isOpen = !sign.startsWith('#');
    }
    start += line.length + 1;
  }
  return blocks;
}
