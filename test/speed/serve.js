// Sends dist the way Vercel does: compressed, with our headers and without the ending .html. The preview
// of Vite does not compress, and then the times would mean nothing. There is no API, so the page also
// shows how it stands when nothing answers.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import { PAGE_HEADERS } from '../../server/headers.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const TEXT = new Set(['.html', '.js', '.css', '.svg']);
const compress = promisify(brotliCompress);

/** @param {string} path */
async function load(path) {
  const page = path.endsWith('/') ? `${path}index.html` : `${path}.html`;
  const file = extname(path) ? path : page;
  const ending = extname(file);
  const body = await readFile(join('dist', file));
  return {
    body: TEXT.has(ending) ? await compress(body) : body,
    headers: {
      ...PAGE_HEADERS,
      'content-type':
        TYPES[/** @type {keyof typeof TYPES} */ (ending)] ?? 'application/octet-stream',
      ...(TEXT.has(ending) && { 'content-encoding': 'br' }),
    },
  };
}

/** @type {Map<string, ReturnType<typeof load>>} */
const files = new Map();

createServer(async (request, response) => {
  // Reading the address this way also takes every ../ out of it.
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (!files.has(path)) files.set(path, load(path));
  try {
    const { headers, body } = await /** @type {ReturnType<typeof load>} */ (files.get(path));
    response.writeHead(200, headers).end(body);
  } catch {
    // Not there. The page has to live with that.
    response.writeHead(404).end();
  }
}).listen(4174, '127.0.0.1');
