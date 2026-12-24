// Puts the shared head, header and footer into each page at build time, so that they are real HTML
// and work without JavaScript. A page asks for one with <!-- include: header -->.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PAGES, PAGES_DIR } from './pages.js';

const PARTIALS_DIR = 'src/partials';

/** @param {string} html @param {string} address */
export const markCurrent = (html, address) =>
  html.replaceAll(`<a href="${address}">`, `<a href="${address}" aria-current="page">`);

/** @returns {import('vite').Plugin} */
export function partials() {
  let root = '';
  return {
    name: 'cluzn-partials',
    configResolved(config) {
      root = config.root;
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
          const partial = readFileSync(join(root, PARTIALS_DIR, `${name}.html`), 'utf8').trim();
          return address ? markCurrent(partial, address) : partial;
        });
      },
    },
  };
}
