// Every address of the site and the file behind it. The build, the dev server, the preview server
// and the tests all read this list.

export const PAGES_DIR = 'src/pages';
export const NOT_FOUND = '404.html';

/** Only served while developing, and never part of the build. @type {Record<string, string>} */
export const DEV_PAGES = { '/_ui': '_ui.html' };

/** @type {Record<string, string>} */
export const PAGES = {
  '/': 'index.html',
  '/app': 'app/index.html',
  '/app/lend': 'app/lend.html',
  '/app/borrow': 'app/borrow.html',
  '/app/stake': 'app/stake.html',
  '/app/keys': 'app/keys.html',
  '/compute': 'compute.html',
  '/board': 'board.html',
  // Vercel looks for a file before it reads its rewrites, and programs that build link previews need
  // another answer here. So the file has another name, and vercel.json knows it.
  '/agent': 'agent-page.html',
  '/ask': 'ask.html',
  '/docs': 'docs/index.html',
  '/docs/borrow': 'docs/borrow.html',
  '/docs/lend': 'docs/lend.html',
  '/docs/lines': 'docs/lines.html',
  '/docs/score': 'docs/score.html',
  '/docs/compute': 'docs/compute.html',
  '/docs/mcp': 'docs/mcp.html',
  '/docs/api': 'docs/api.html',
  '/docs/contracts': 'docs/contracts.html',
  '/docs/risks': 'docs/risks.html',
  '/docs/questions': 'docs/questions.html',
  '/status': 'status.html',
  '/operator': 'operator.html',
  '/terms': 'terms.html',
  '/privacy': 'privacy.html',
};
