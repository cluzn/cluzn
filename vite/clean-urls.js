// Serves /app/lend from src/pages/app/lend.html while developing and previewing. In production
// vercel.json does the same with cleanUrls and trailingSlash.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEV_PAGES, NOT_FOUND, PAGES, PAGES_DIR } from './pages.js';

/**
 * @param {string} url path and query as the browser sent them
 * @param {Record<string, string>} [pages]
 * @returns {{ file: string, search: string } | { redirect: string } | null} null: not one of our pages
 */
export function resolvePage(url, pages = PAGES) {
  const at = url.indexOf('?');
  const path = at < 0 ? url : url.slice(0, at);
  const search = at < 0 ? '' : url.slice(at);
  if (Object.hasOwn(pages, path)) return { file: pages[path], search };

  const trimmed = path.replace(/\/+$/, '');
  const address = Object.hasOwn(pages, trimmed)
    ? trimmed
    : Object.keys(pages).find((key) => `/${pages[key]}` === path);
  return address ? { redirect: address + search } : null;
}

/** @typedef {import('node:http').IncomingMessage} Req */
/** @typedef {import('node:http').ServerResponse} Res */

/**
 * @param {string} prefix folder the page files are served from
 * @param {Record<string, string>} pages
 * @param {(url: string) => Promise<string>} notFound
 */
function createMiddlewares(prefix, pages, notFound) {
  /** @type {WeakSet<Req>} */
  const known = new WeakSet();
  const isRead = (/** @type {Req} */ req) => req.method === 'GET' || req.method === 'HEAD';

  return {
    /** @param {Req} req @param {Res} res @param {() => void} next */
    before(req, res, next) {
      const page = isRead(req) ? resolvePage(req.url ?? '/', pages) : null;
      if (page && 'redirect' in page) {
        res.writeHead(308, { location: page.redirect }).end();
        return;
      }
      if (page) {
        known.add(req);
        req.url = `${prefix}/${page.file}${page.search}`;
      }
      next();
    },
    /** @param {Req} req @param {Res} res @param {(error?: unknown) => void} next */
    after(req, res, next) {
      if (known.has(req) || !isRead(req)) return next();
      notFound(req.url ?? '/').then((html) => {
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
        res.end(req.method === 'HEAD' ? undefined : html);
      }, next);
    },
  };
}

/** @returns {import('vite').Plugin} */
export function cleanUrls() {
  return {
    name: 'cluzn-clean-urls',
    enforce: 'post',
    configureServer(server) {
      const file = join(server.config.root, PAGES_DIR, NOT_FOUND);
      const { before, after } = createMiddlewares(
        `/${PAGES_DIR}`,
        { ...PAGES, ...DEV_PAGES },
        async (url) =>
          server.transformIndexHtml(
            `/${PAGES_DIR}/${NOT_FOUND}`,
            await readFile(file, 'utf8'),
            url,
          ),
      );
      server.middlewares.use(before);
      return () => server.middlewares.use(after);
    },
    configurePreviewServer(server) {
      const file = join(server.config.root, server.config.build.outDir, NOT_FOUND);
      const { before, after } = createMiddlewares('', PAGES, () => readFile(file, 'utf8'));
      server.middlewares.use(before);
      return () => server.middlewares.use(after);
    },
    // The build keeps source folders in the output. Visitors should get /app/lend, not /src/pages/app/lend.
    generateBundle(_options, bundle) {
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type !== 'asset' || !name.startsWith(`${PAGES_DIR}/`)) continue;
        delete bundle[name];
        this.emitFile({
          type: 'asset',
          fileName: name.slice(PAGES_DIR.length + 1),
          source: item.source,
        });
      }
    },
  };
}
