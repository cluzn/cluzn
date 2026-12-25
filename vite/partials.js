// Puts the shared head, header and footer into each page at build time, so that they are real HTML
// and work without JavaScript. A page asks for one with <!-- include: header -->.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { selectChain } from '../src/config/chain.js';
import { site } from '../src/config/site.js';
import { homeMeta } from './home-meta.js';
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

/**
 * List items for the links that exist. Only web addresses, because this becomes HTML as it is.
 *
 * @param {{ x: string, github: string }} links
 */
export const socialLinks = ({ x, github }) =>
  Object.entries({ X: x, GitHub: github })
    .filter(([, url]) => /^https:\/\/[\w./-]+$/.test(url))
    .map(([name, url]) => `<li><a href="${url}" rel="noreferrer">${name}</a></li>`)
    .join('');

/** @returns {import('vite').Plugin} */
export function partials() {
  let root = '';
  let network = '';
  /** @type {string | undefined} */
  let siteUrl;
  return {
    name: 'cluzn-partials',
    configResolved(config) {
      root = config.root;
      siteUrl = config.env.VITE_SITE_URL;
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
        const withMeta = html.replace('<!-- home-meta -->', () =>
          homeMeta({
            title: /<title>([^<]*)</.exec(html)?.[1] ?? '',
            description: /name="description"\s+content="([^"]*)"/.exec(html)?.[1] ?? '',
            siteUrl,
            links: Object.values(site).filter(Boolean),
          }),
        );
        return withMeta.replace(/<!-- include: ([a-z-]+) -->/g, (_match, name) => {
          const partial = readFileSync(join(root, PARTIALS_DIR, `${name}.html`), 'utf8')
            .trim()
            .replaceAll('{{network}}', network)
            .replaceAll('{{social}}', socialLinks(site));
          return address ? markCurrent(partial, address) : partial;
        });
      },
    },
  };
}
