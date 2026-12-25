// Tags for link previews and search engines, robots.txt, sitemap.xml and the web manifest. They need the
// full address of the site, which only the build knows, so they cannot stand in the pages themselves.
import { escapeHtml, writeTags } from '../src/lib/tags.js';
import { site } from '../src/config/site.js';
import { PAGES } from './pages.js';

const NAME = 'Cluzn';
const COLOUR = '#0d2f20';

/** Only for somebody who is signed in, so there is nothing in them to find. */
export const CLOSED = ['/operator', '/app/keys'];

/** One address for many agents. Each one is a page of its own, and the server knows its picture. */
const MANY = '/agent';

/** @param {string} text as it stands in HTML */
const plain = (text) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

/**
 * @param {{ title: string, description: string, address?: string, siteUrl?: string, links?: string[] }} page
 *   address: without it the page is not for search engines
 *   siteUrl: without it everything that needs a full address is left out instead of guessed
 */
export function pageMeta({ title, description, address, siteUrl, links = [] }) {
  /** @type {[string, string, string][]} */
  const tags = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', NAME],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['name', 'twitter:card', 'summary_large_image'],
  ];
  const origin = siteUrl ? new URL(siteUrl).origin : null;
  if (origin) {
    tags.push(
      ['property', 'og:image', `${origin}/og.png`],
      ['property', 'og:image:width', '1200'],
      ['property', 'og:image:height', '630'],
      ['property', 'og:image:alt', 'The Cluzn logo: folded gold around an emerald'],
    );
  }
  const lines = writeTags(tags);
  if (origin && address && address !== MANY) {
    lines.push(
      ...writeTags([['property', 'og:url', origin + address]]),
      `<link rel="canonical" href="${origin}${address}" />`,
    );
  }
  if (origin && address === '/') lines.push(structuredData(origin, description, links));
  return lines.join('\n    ');
}

/** @param {string} origin @param {string} description @param {string[]} links */
function structuredData(origin, description, links) {
  const graph = [
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: NAME,
      url: `${origin}/`,
      description,
      publisher: { '@id': `${origin}/#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: NAME,
      url: `${origin}/`,
      logo: `${origin}/icon-512.png`,
      ...(links.length > 0 && { sameAs: links }),
    },
  ];
  // "<" is written as an escape, so that no text in here can ever close the script.
  const data = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
  return `<script type="application/ld+json">${data.replaceAll('<', '\\u003c')}</script>`;
}

/** The files that search engines and phones ask for. @param {string} [siteUrl] @returns {Record<string, string>} */
export function filesForRobots(siteUrl) {
  const origin = siteUrl ? new URL(siteUrl).origin : null;
  const open = Object.keys(PAGES).filter((page) => !CLOSED.includes(page) && page !== MANY);
  return {
    'robots.txt': [
      'User-agent: *',
      ...CLOSED.map((page) => `Disallow: ${page}`),
      ...(origin ? ['', `Sitemap: ${origin}/sitemap.xml`] : []),
      '',
    ].join('\n'),
    'site.webmanifest': JSON.stringify(
      {
        name: NAME,
        short_name: NAME,
        description: 'Credit and compute for AI agents on Robinhood Chain',
        start_url: '/',
        display: 'browser',
        background_color: COLOUR,
        theme_color: COLOUR,
        icons: [192, 512].map((size) => ({
          src: `/icon-${size}.png`,
          sizes: `${size}x${size}`,
          type: 'image/png',
        })),
      },
      null,
      2,
    ),
    ...(origin && {
      'sitemap.xml': [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...open.map((page) => `  <url><loc>${escapeHtml(origin + page)}</loc></url>`),
        '</urlset>',
        '',
      ].join('\n'),
    }),
  };
}

/** @returns {import('vite').Plugin} */
export function meta() {
  /** @type {string | undefined} */
  let siteUrl;
  return {
    name: 'cluzn-meta',
    configResolved({ env }) {
      siteUrl = env.VITE_SITE_URL;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const files = filesForRobots(siteUrl);
        const name = (req.url ?? '').split('?')[0].slice(1);
        if (!Object.hasOwn(files, name)) return next();
        res.end(files[name]);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { filename }) {
        const file = filename.replaceAll('\\', '/').split('/src/pages/')[1];
        const address = Object.keys(PAGES).find((key) => PAGES[key] === file);
        const closed = !address || CLOSED.includes(address);
        const tags = pageMeta({
          title: plain(/<title>([^<]*)</.exec(html)?.[1] ?? ''),
          description: plain(/name="description"\s+content="([^"]*)"/.exec(html)?.[1] ?? ''),
          address: closed ? undefined : address,
          siteUrl,
          links: Object.values(site).filter(Boolean),
        });
        const hide = closed ? '    <meta name="robots" content="noindex" />\n' : '';
        return html.replace('</head>', () => `${hide}    ${tags}\n  </head>`);
      },
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(filesForRobots(siteUrl))) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}
