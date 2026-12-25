import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { robinhood } from 'viem/chains';
import { describe, expect, it } from 'vitest';
import { resolvePage } from '../../vite/clean-urls.js';
import { DEV_PAGES, NOT_FOUND, PAGES, PAGES_DIR } from '../../vite/pages.js';
import { bodyOf, filesOf, readDocs } from '../../vite/docs/index.js';
import { githubLink, markCurrent, socialLinks } from '../../vite/partials.js';

describe('resolvePage', () => {
  it.each([
    ['/', { file: 'index.html', search: '' }],
    ['/app', { file: 'app/index.html', search: '' }],
    ['/agent?id=7', { file: 'agent-page.html', search: '?id=7' }],
    ['/app/', { redirect: '/app' }],
    ['/app/lend.html?a=1', { redirect: '/app/lend?a=1' }],
    ['/app/index.html', { redirect: '/app' }],
    ['/index.html', { redirect: '/' }],
    ['/nothing', null],
    ['/constructor', null],
    ['//elsewhere/', null],
    ['/_ui', null],
    ['/src/lib/dom.js', null],
  ])('%s', (url, result) => expect(resolvePage(url)).toEqual(result));
});

const SITE = 'https://site.test';
const docs = readDocs({ root: process.cwd(), site: SITE, chain: robinhood });
/** The file of a page as the visitor gets it, without the shared parts. @param {string} file */
const readPage = (file) => {
  const html = readFileSync(file, 'utf8');
  const doc = docs.find(({ address }) => file === `${PAGES_DIR}/${PAGES[address]}`);
  return doc ? html.replace('<!-- docs: page -->', () => bodyOf(docs, doc)) : html;
};

describe('pages', () => {
  it('lists every page file, and every listed file exists', () => {
    const files = readdirSync(PAGES_DIR, { recursive: true })
      .map((file) => String(file).replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.html'));
    expect(files.sort()).toEqual(
      [...Object.values(PAGES), ...Object.values(DEV_PAGES), NOT_FOUND].sort(),
    );
  });

  // In production the address is only the file name without .html, so the two have to agree.
  it.each(Object.entries(PAGES))('%s matches its file name', (address, file) => {
    const served = `/${file}`.replace(/(\/index)?\.html$/, '') || '/';
    const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
    const own = rewrites.find(
      (/** @type {any} */ { source, has }) => source === address && !has,
    )?.destination;
    expect(served).toBe(own ?? address);
  });

  it('only links to pages that exist', () => {
    const files = [...Object.values(PAGES), NOT_FOUND].map((file) => `${PAGES_DIR}/${file}`);
    files.push(...['header', 'footer', 'rail'].map((name) => `src/partials/${name}.html`));
    for (const file of files) {
      for (const [, href] of readPage(file).matchAll(/<a [^>]*href="(\/[^"]*)"/g)) {
        if (href in filesOf(docs, SITE)) continue;
        const [address, place] = href.split('#');
        expect(PAGES, `${href} in ${file}`).toHaveProperty([address]);
        if (!place) continue;
        const target = readPage(`${PAGES_DIR}/${PAGES[address]}`);
        expect(target, `${href} in ${file}`).toContain(`id="${place}"`);
      }
    }
  });

  it('leaves out public links that are not known yet', () => {
    expect(socialLinks({ x: '', github: '' })).toBe('');
    expect(githubLink({ github: '' })).toBe('');
    expect(socialLinks({ x: 'https://x.com/cluzn', github: '' })).toBe(
      '<li><a href="https://x.com/cluzn" rel="noreferrer">X</a></li>',
    );
    expect(socialLinks({ x: 'https://x.com/"><script>', github: 'javascript:1' })).toBe('');
    expect(githubLink({ github: 'javascript:1' })).toBe('');
  });

  it('links to GitHub with its mark in the header and the footer', () => {
    const github = 'https://example.com/cluzn';
    const header = githubLink({ github });
    expect(header).toContain(`href="${github}"`);
    expect(header).toContain('aria-label="Cluzn on GitHub"');
    expect(header).toContain('<svg');
    expect(socialLinks({ x: '', github })).toMatch(
      /^<li><a href="[^"]+"[^>]*><svg.+<\/svg>GitHub<\/a><\/li>$/,
    );
  });

  it('marks the current page only', () => {
    const html = '<a href="/app">A</a><a href="/app/lend">B</a>';
    expect(markCurrent(html, '/app')).toBe(
      '<a href="/app" aria-current="page">A</a><a href="/app/lend">B</a>',
    );
    expect(markCurrent('<a href="/docs">Docs</a>', '/docs/mcp')).toContain('aria-current="true"');
  });
});

describe('vercel.json', () => {
  it('uses the same rules and points at files that exist', () => {
    const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
    expect(config).toMatchObject({ cleanUrls: true, trailingSlash: false });
    expect(config.rewrites[0]).toEqual({ source: '/api/(.*)', destination: '/api/index' });
    expect(existsSync('api/index.js')).toBe(true);
  });
});
