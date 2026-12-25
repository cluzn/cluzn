// Puts the shared head, header and footer into each page at build time, so that they are real HTML
// and work without JavaScript. A page asks for one with <!-- include: header -->.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { selectChain } from '../src/config/chain.js';
import { site } from '../src/config/site.js';
import { PAGES, PAGES_DIR } from './pages.js';

const PARTIALS_DIR = 'src/partials';

/** @param {string} html @param {string} address */
export function markCurrent(html, address) {
  const marked = html.replaceAll(
    `<a href="${address}">`,
    `<a href="${address}" aria-current="page">`,
  );
  // The other pages of the documentation belong to the same link.
  if (!address.startsWith('/docs/')) return marked;
  return marked.replaceAll('<a href="/docs">', '<a href="/docs" aria-current="true">');
}

// Only web addresses, because these links become HTML as they are.
const isAddress = (/** @type {string} */ url) => /^https:\/\/[\w./-]+$/.test(url);

const GITHUB_MARK =
  '<svg class="github-mark" viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>';

/** The mark in the header, or nothing without an address. @param {{ github: string }} links */
export const githubLink = ({ github }) =>
  isAddress(github)
    ? `<a class="header-github" href="${github}" rel="noreferrer" aria-label="Cluzn on GitHub">${GITHUB_MARK}</a>`
    : '';

/**
 * List items of the footer for the links that exist.
 *
 * @param {{ x: string, github: string }} links
 */
export const socialLinks = ({ x, github }) =>
  Object.entries({ X: x, GitHub: github })
    .filter(([, url]) => isAddress(url))
    .map(([name, url]) =>
      name === 'GitHub'
        ? `<li><a class="footer-github" href="${url}" rel="noreferrer" aria-label="Cluzn on GitHub">${GITHUB_MARK}</a></li>`
        : `<li><a href="${url}" rel="noreferrer">${name}</a></li>`,
    )
    .join('');

/** @returns {import('vite').Plugin} */
export function partials() {
  let root = '';
  let network = '';
  return {
    name: 'cluzn-partials',
    configResolved(config) {
      root = config.root;
      network = selectChain(config.env.VITE_CHAIN).testnet ? 'Testnet' : 'Robinhood Chain';
    },
    configureServer(server) {
      server.watcher.on('change', (file) => {
        if (relative(join(root, PARTIALS_DIR), file).startsWith('..')) return;
        server.ws.send({ type: 'full-reload' });
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { filename }) {
        const file = relative(join(root, PAGES_DIR), filename).replaceAll('\\', '/');
        const address = Object.keys(PAGES).find((key) => PAGES[key] === file);
        // The name can only be letters and dashes, so an include never leaves the partials folder.
        return html.replace(/<!-- include: ([a-z-]+) -->/g, (_match, name) => {
          const partial = readFileSync(join(root, PARTIALS_DIR, `${name}.html`), 'utf8')
            .trim()
            .replaceAll('{{network}}', network)
            .replaceAll('{{github}}', githubLink(site))
            .replaceAll('{{social}}', socialLinks(site));
          return address ? markCurrent(partial, address) : partial;
        });
      },
    },
  };
}
