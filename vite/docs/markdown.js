// Markdown to HTML for our own documentation, while the site is built. It knows what those pages use and
// nothing more. Everything is escaped, so a "<" in an example stays a "<".

/** @typedef {{ level: 2 | 3, id: string, title: string }} Heading */
/** @typedef {{ id: string, title: string, text: string }} Section what the search looks through */

/** @param {string} text */
export const escapeHtml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

const INLINE = /`(?<code>[^`]+)`|\*\*(?<bold>.+?)\*\*|\[(?<label>[^\]]+)\]\((?<href>[^)\s]+)\)/g;
const LINK = /^(https:\/\/|\/(?!\/)|#)/;

/** @param {string} text @returns {string} */
function inline(text) {
  let html = '';
  let from = 0;
  for (const match of text.matchAll(INLINE)) {
    const { code, bold, label, href } = /** @type {Record<string, string>} */ (match.groups);
    html += escapeHtml(text.slice(from, match.index));
    if (code !== undefined) html += `<code>${escapeHtml(code)}</code>`;
    else if (bold !== undefined) html += `<strong>${inline(bold)}</strong>`;
    else {
      if (!LINK.test(href)) throw new Error(`A link of the docs leads nowhere: ${href}`);
      const rel = href.startsWith('https:') ? ' rel="noreferrer"' : '';
      html += `<a href="${escapeHtml(href)}"${rel}>${inline(label)}</a>`;
    }
    from = match.index + match[0].length;
  }
  return html + escapeHtml(text.slice(from));
}

/** Only the words. @param {string} text */
export const plain = (text) =>
  text.replace(INLINE, (_all, code, bold, label) => code ?? bold ?? label);

/** @param {string} title */
export const slug = (title) =>
  plain(title)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_]+/gu, '-')
    .replace(/^-|-$/g, '');

const LANGUAGES = /** @type {Record<string, string>} */ ({
  sh: 'Command',
  json: 'JSON',
  js: 'JavaScript',
});

/** @param {string} info what stands behind the three marks @param {string} code */
function codeBlock(info, code) {
  const [language] = info.split(' ');
  const label = /title="([^"]+)"/.exec(info)?.[1] ?? LANGUAGES[language] ?? 'Text';
  // Focusable, because a long line scrolls sideways and keys must be able to reach its end.
  return `<div class="code"><div class="code-head"><p>${escapeHtml(label)}</p></div><pre tabindex="0" role="region" aria-label="${escapeHtml(label)}"><code>${escapeHtml(code)}</code></pre></div>`;
}

/** @param {string} line */
const cells = (line) =>
  line
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());

/** @param {string[]} lines */
function tableBlock(lines) {
  const [head, , ...rows] = lines.map(cells);
  const hasHead = head.some((cell) => cell !== '');
  const headHtml = hasHead
    ? `<thead><tr>${head.map((cell) => `<th scope="col">${inline(cell)}</th>`).join('')}</tr></thead>`
    : '';
  const body = rows
    .map(
      ([first, ...others]) =>
        `<tr><th scope="row">${inline(first)}</th>${others.map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`,
    )
    .join('');
  return `<div class="docs-table" tabindex="0" role="region" aria-label="Table"><table>${headHtml}<tbody>${body}</tbody></table></div>`;
}

/** @param {string[]} lines @param {'ul' | 'ol'} tag */
const listBlock = (lines, tag) =>
  `<${tag}>${lines.map((line) => `<li>${inline(line.replace(/^(-|\d+\.) /, ''))}</li>`).join('')}</${tag}>`;

/**
 * The title and the sentence below it stand in the head of the page, so they are not part of the HTML.
 *
 * @param {string} markdown
 * @returns {{ title: string, lead: string, html: string, headings: Heading[], sections: Section[] }}
 */
export function renderDocs(markdown) {
  const start = /^# (.+)\n\n(.+)\n/.exec(markdown);
  if (!start) throw new Error('A page of the docs starts with a title and one sentence.');
  const [all, title, lead] = start;
  /** @type {Heading[]} */
  const headings = [];
  /** @type {Section[]} */
  const sections = [{ id: '', title, text: lead }];
  const html = [];
  const note = (/** @type {string} */ text) => {
    const last = /** @type {Section} */ (sections.at(-1));
    last.text = `${last.text} ${text}`.trim();
  };

  const lines = markdown.slice(all.length).split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    /** The lines from here on that belong together. @param {(next: string) => boolean} belongs */
    const take = (belongs) => {
      const taken = [];
      while (i < lines.length && belongs(lines[i])) taken.push(lines[i++]);
      i -= 1;
      return taken;
    };
    if (line.trim() === '') continue;
    const heading = /^(##|###) (.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length === 2 ? 2 : 3;
      const id = slug(heading[2]);
      if (headings.some((other) => other.id === id)) throw new Error(`Two titles are called ${id}`);
      headings.push({ level, id, title: plain(heading[2]) });
      sections.push({ id, title: plain(heading[2]), text: '' });
      html.push(`<h${level} id="${id}"><a href="#${id}">${inline(heading[2])}</a></h${level}>`);
    } else if (line.startsWith('```')) {
      const end = lines.indexOf('```', i + 1);
      if (end < 0) throw new Error('A code block of the docs has no end.');
      html.push(codeBlock(line.slice(3), lines.slice(i + 1, end).join('\n')));
      i = end;
    } else if (line.startsWith('|')) {
      const rows = take((next) => next.startsWith('|'));
      html.push(tableBlock(rows));
      note(rows.filter((_, row) => row !== 1).map((row) => plain(cells(row).join(' '))).join(' '));
    } else if (/^(-|\d+\.) /.test(line)) {
      const sign = line.startsWith('- ') ? /^- / : /^\d+\. /;
      const items = take((next) => sign.test(next));
      html.push(listBlock(items, line.startsWith('- ') ? 'ul' : 'ol'));
      note(items.map((item) => plain(item.replace(sign, ''))).join(' '));
    } else {
      html.push(`<p>${inline(line)}</p>`);
      note(plain(line));
    }
  }
  return { title, lead: plain(lead), html: html.join('\n'), headings, sections };
}
