// An answer as text on the page, with its numbers linked to the step they come from.
import { h } from '../../lib/dom.js';
import { parseMarkdown } from '../../lib/markdown.js';

/** @typedef {{ start: number, end: number, step: number }} Link */

/**
 * @param {import('../../lib/markdown.js').Piece} piece
 * @param {Link[]} links
 * @param {(step: number) => void} open
 */
function withLinks({ text, start }, links, open) {
  /** @type {(Node | string)[]} */
  const parts = [];
  let at = 0;
  for (const link of links) {
    const from = Math.max(link.start - start, at);
    const to = Math.min(link.end - start, text.length);
    if (to <= from) continue;
    const words = text.slice(from, to);
    const shown = words.trim();
    const lead = words.length - words.trimStart().length;
    parts.push(
      text.slice(at, from + lead),
      h(
        'button',
        {
          type: 'button',
          class: 'sourced',
          title: 'Show where this comes from',
          onClick: () => open(link.step),
        },
        shown,
      ),
    );
    at = from + lead + shown.length;
  }
  parts.push(text.slice(at));
  return parts;
}

/**
 * @param {string} text
 * @param {Link[]} links
 * @param {(step: number) => void} open shows a step
 * @returns {Node[]}
 */
export function renderAnswer(text, links, open) {
  const piece = (/** @type {import('../../lib/markdown.js').Piece} */ item) => {
    const words = withLinks(item, links, open);
    if (item.bold) return h('strong', null, words);
    if (item.code) return h('code', null, words);
    // A button inside of a link would be two things to press in one place.
    if (item.href) return h('a', { href: item.href }, item.text);
    return words;
  };
  return parseMarkdown(text).map(({ kind, lines }) => {
    if (kind === 'text') {
      return h(
        'p',
        null,
        lines.flatMap((line, i) => [i > 0 ? ' ' : '', ...line.flatMap(piece)]),
      );
    }
    return h(
      kind === 'numbers' ? 'ol' : 'ul',
      null,
      lines.map((line) => h('li', null, line.flatMap(piece))),
    );
  });
}
