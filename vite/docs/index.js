// Builds the documentation from src/docs/*.md: the pages, a raw Markdown version of each, the list for the
// search, and /llms.txt.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { selectChain } from '../../src/config/chain.js';
import { DOCS_PAGES } from '../../src/docs/pages.js';
import { PAGES, PAGES_DIR } from '../pages.js';
import { EXAMPLE_SITE, expandDocs } from './expand.js';
import { escapeHtml, renderDocs } from './markdown.js';

const HEAD = '<!-- docs: head -->';
const BODY = '<!-- docs: page -->';

/** @typedef {import('./expand.js').Place} Place */

/** @param {Place} place */
export const readDocs = (place) =>
  DOCS_PAGES.map((page) => {
    const source = readFileSync(join(place.root, 'src/docs', `${page.name}.md`), 'utf8');
    const markdown = expandDocs(source, place);
    return { ...page, markdown, ...renderDocs(markdown) };
  });
/** @typedef {ReturnType<typeof readDocs>[number]} Doc */

/** @param {Doc} doc */
export const headOf = ({ title, lead, address }) =>
  [
    `<title>${title === 'Start here' ? 'Docs' : `${escapeHtml(title)} | Docs`} | Cluzn</title>`,
    `<meta name="description" content="${escapeHtml(lead)}" />`,
    `<link rel="alternate" type="text/markdown" href="${address}.md" />`,
  ].join('\n    ');

/** @param {Doc[]} docs @param {Doc} doc */
function menuOf(docs, doc) {
  const items = docs.map((other) => {
    if (other !== doc) return `<li><a href="${other.address}">${escapeHtml(other.title)}</a></li>`;
    const parts = doc.headings
      .filter(({ level }) => level === 2)
      .map(({ id, title }) => `<li><a href="#${id}">${escapeHtml(title)}</a></li>`)
      .join('');
    return `<li><a href="${doc.address}" aria-current="page">${escapeHtml(doc.title)}</a>${parts && `<ul role="list" class="docs-parts">${parts}</ul>`}</li>`;
  });
  return `<ul role="list" class="docs-pages">${items.join('')}</ul>`;
}

/** @param {Doc[]} docs @param {Doc} doc */
export function bodyOf(docs, doc) {
  const at = docs.indexOf(doc);
  const near = [
    ['Before', docs[at - 1]],
    ['Next', docs[at + 1]],
  ]
    .filter(([, other]) => other)
    .map(([word, other]) => {
      const { address, title } = /** @type {Doc} */ (other);
      return `<li><span class="small dim">${word}</span><a href="${address}">${escapeHtml(title)}</a></li>`;
    })
    .join('');
  return `<!-- include: header -->
    <main id="main" tabindex="-1">
      <header class="page-head">
        <div class="container page-head-text">
          <h1>${escapeHtml(doc.title)}</h1>
          <p class="lead">${escapeHtml(doc.lead)}</p>
        </div>
        <div class="engraving" data-petals="13"></div>
      </header>
      <div class="container page-body">
        <div class="with-contents docs">
          <nav class="contents docs-nav" aria-label="Documentation">
            <div data-slot="search"></div>
            <details class="docs-menu">
              <summary>All pages</summary>
              ${menuOf(docs, doc)}
            </details>
          </nav>
          <article class="prose docs-text">
${doc.html}
            <footer class="docs-end">
              <ul role="list" class="docs-near">${near}</ul>
              <p class="small"><a href="${doc.address}.md">This page as Markdown</a></p>
            </footer>
          </article>
        </div>
      </div>
    </main>
    <!-- include: footer -->`;
}

/** Links lead to this site also when somebody reads the text elsewhere. @param {string} markdown @param {string} site */
const withFullLinks = (markdown, site) => markdown.replaceAll('](/', `](${site}/`);

/** A short map for models. @param {Doc[]} docs @param {string} site */
const llmsText = (docs, site) =>
  [
    '# Cluzn',
    '',
    '> Credit and prepaid GPU time for AI agents on Robinhood Chain. Agents borrow USDG on small lines that somebody covers, repay, and build a public record. The contracts have not been audited.',
    '',
    '## Docs',
    '',
    ...docs.map(({ title, lead, address }) => `- [${title}](${site}${address}.md): ${lead}`),
    '',
    '## For programs',
    '',
    `- [MCP server](${site}/api/mcp): Streamable HTTP, no account needed, seven functions that only read`,
    `- [OpenAPI](${site}/api/v1/openapi.json): the same seven functions as a REST API`,
    '',
  ].join('\n');

/** Everything that is not a page, by its address. @param {Doc[]} docs @param {string} site @returns {Record<string, string>} */
export const filesOf = (docs, site) => ({
  '/llms.txt': llmsText(docs, site),
  '/docs/search.json': JSON.stringify(
    docs.flatMap(({ title: page, address, sections }) =>
      sections.map(({ id, title, text }) => ({
        address: id ? `${address}#${id}` : address,
        page,
        title,
        text,
      })),
    ),
  ),
  ...Object.fromEntries(
    docs.map(({ address, markdown }) => [`${address}.md`, withFullLinks(markdown, site)]),
  ),
});

/** @param {string} address */
const typeOf = (address) =>
  address.endsWith('.json')
    ? 'application/json; charset=utf-8'
    : `text/${address.endsWith('.md') ? 'markdown' : 'plain'}; charset=utf-8`;

/** Has to stand before partials(), because the pages ask for the shared header and footer. @returns {import('vite').Plugin} */
export function docs() {
  /** @type {Place} */
  let place;
  const read = () => readDocs(place);
  return {
    name: 'cluzn-docs',
    configResolved({ root, env }) {
      const { VITE_SITE_URL: url, VITE_CHAIN: name } = env;
      place = { root, site: url ? new URL(url).origin : EXAMPLE_SITE, chain: selectChain(name) };
    },
    configureServer(server) {
      const folders = ['src/docs', 'examples'].map((name) => join(place.root, name));
      server.watcher.add(folders);
      server.watcher.on('change', (file) => {
        if (folders.every((folder) => relative(folder, file).startsWith('..'))) return;
        server.ws.send({ type: 'full-reload' });
      });
      server.middlewares.use((req, res, next) => {
        const address = (req.url ?? '').split('?')[0];
        if (!/^\/(llms\.txt|docs(\/|\.md$))/.test(address)) return next();
        const files = filesOf(read(), place.site);
        if (!Object.hasOwn(files, address)) return next();
        res.setHeader('content-type', typeOf(address));
        res.end(files[address]);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { filename }) {
        if (!html.includes(BODY)) return html;
        const file = relative(join(place.root, PAGES_DIR), filename).replaceAll('\\', '/');
        const all = read();
        const doc = all.find(({ address }) => PAGES[address] === file);
        if (!doc) throw new Error(`${file} is not a page of the docs`);
        return html.replace(HEAD, () => headOf(doc)).replace(BODY, () => bodyOf(all, doc));
      },
    },
    generateBundle() {
      for (const [address, source] of Object.entries(filesOf(read(), place.site))) {
        this.emitFile({ type: 'asset', fileName: address.slice(1), source });
      }
    },
  };
}
