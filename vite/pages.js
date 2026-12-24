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
  '/compute': 'compute.html',
  '/board': 'board.html',
  '/agent': 'agent.html',
  '/ask': 'ask.html',
  '/docs': 'docs.html',
  '/status': 'status.html',
  '/operator': 'operator.html',
  '/terms': 'terms.html',
  '/privacy': 'privacy.html',
};
