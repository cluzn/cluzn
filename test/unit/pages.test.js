import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolvePage } from '../../vite/clean-urls.js';
import { NOT_FOUND, PAGES, PAGES_DIR } from '../../vite/pages.js';
import { markCurrent } from '../../vite/partials.js';

describe('resolvePage', () => {
  it.each([
    ['/', { file: 'index.html', search: '' }],
    ['/app', { file: 'app/index.html', search: '' }],
    ['/agent?id=7', { file: 'agent.html', search: '?id=7' }],
    ['/app/', { redirect: '/app' }],
    ['/app/lend.html?a=1', { redirect: '/app/lend?a=1' }],
    ['/app/index.html', { redirect: '/app' }],
    ['/index.html', { redirect: '/' }],
    ['/nothing', null],
    ['/constructor', null],
    ['//elsewhere/', null],
    ['/src/lib/dom.js', null],
  ])('%s', (url, result) => expect(resolvePage(url)).toEqual(result));
});

describe('pages', () => {
  it('lists every page file, and every listed file exists', () => {
    const files = readdirSync(PAGES_DIR, { recursive: true })
      .map((file) => String(file).replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.html'));
    expect(files.sort()).toEqual([...Object.values(PAGES), NOT_FOUND].sort());
  });

  // In production the address is only the file name without .html, so the two have to agree.
  it.each(Object.entries(PAGES))('%s matches its file name', (address, file) => {
    expect(`/${file}`.replace(/(\/index)?\.html$/, '') || '/').toBe(address);
  });

  it('only links to pages that exist', () => {
    const files = [...Object.values(PAGES), NOT_FOUND].map((file) => `${PAGES_DIR}/${file}`);
    files.push('src/partials/header.html', 'src/partials/footer.html');
    for (const file of files) {
      for (const [, href] of readFileSync(file, 'utf8').matchAll(/<a [^>]*href="(\/[^"]*)"/g)) {
        expect(PAGES, `${href} in ${file}`).toHaveProperty([href]);
      }
    }
  });

  it('marks the current page only', () => {
    const html = '<a href="/app">A</a><a href="/app/lend">B</a>';
    expect(markCurrent(html, '/app')).toBe(
      '<a href="/app" aria-current="page">A</a><a href="/app/lend">B</a>',
    );
  });
});

describe('vercel.json', () => {
  it('uses the same rules and points at files that exist', () => {
    const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
    expect(config).toMatchObject({ cleanUrls: true, trailingSlash: false });
    expect(config.rewrites).toEqual([{ source: '/api/(.*)', destination: '/api/index' }]);
    expect(existsSync('api/index.js')).toBe(true);
  });
});
