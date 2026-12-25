import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shareText } from '../../server/routes/share.js';
import { CLOSED, filesForRobots, pageMeta } from '../../vite/meta.js';
import { PAGES } from '../../vite/pages.js';

const SITE = 'https://site.test';

describe('pageMeta', () => {
  const page = { title: 'A "title"', description: 'Words </script>', address: '/' };

  it('gives full addresses and data that cannot close its script', () => {
    const tags = pageMeta({ ...page, siteUrl: `${SITE}/x`, links: ['https://x.test'] });
    expect(tags).toContain('content="https://site.test/og.png"');
    expect(tags).toContain('<link rel="canonical" href="https://site.test/" />');
    expect(tags).toContain('A &quot;title&quot;');
    const data = /ld\+json">(.*?)<\/script>/.exec(tags)?.[1] ?? '';
    const graph = JSON.parse(data)['@graph'];
    expect(graph.map((/** @type {any} */ item) => item['@type'])).toEqual([
      'WebSite',
      'Organization',
    ]);
    expect(graph[0].description).toBe(page.description);
  });

  it('gives every other page its own address and no data about the site', () => {
    const tags = pageMeta({ ...page, address: '/board', siteUrl: SITE });
    expect(tags).toContain('<link rel="canonical" href="https://site.test/board" />');
    expect(tags).not.toContain('ld+json');
  });

  it('does not call all agents one page', () => {
    const tags = pageMeta({ ...page, address: '/agent', siteUrl: SITE });
    expect(tags).toContain('og:image');
    expect(tags).not.toMatch(/canonical|og:url/);
  });

  it('leaves out what needs an address when there is none', () => {
    expect(pageMeta(page)).not.toMatch(/og:url|og:image|canonical|ld\+json/);
  });
});

describe('files for search engines', () => {
  const files = filesForRobots(SITE);

  it('close the console and the keys, and list every other page', () => {
    expect(files['robots.txt']).toBe(
      'User-agent: *\nDisallow: /operator\nDisallow: /app/keys\n\nSitemap: https://site.test/sitemap.xml\n',
    );
    const listed = [...files['sitemap.xml'].matchAll(/<loc>https:\/\/site\.test(.*?)<\/loc>/g)];
    const hidden = [...CLOSED, '/agent'];
    expect(listed.map(([, page]) => page)).toEqual(
      Object.keys(PAGES).filter((page) => !hidden.includes(page)),
    );
  });

  it('name icons that exist', () => {
    const { icons } = JSON.parse(files['site.webmanifest']);
    expect(icons).toHaveLength(2);
    for (const { src } of icons) expect(existsSync(`public${src}`)).toBe(true);
  });

  it('have no list of addresses without an address', () => {
    expect(filesForRobots()).not.toHaveProperty(['sitemap.xml']);
    expect(filesForRobots()['robots.txt']).not.toContain('Sitemap');
  });
});

describe('the preview of an agent', () => {
  const row = { name: 'Atlas', repaid: 28, volume: '412500000', score: 315 };

  it('says what the record says, with the picture of this agent', () => {
    const html = shareText({ origin: SITE, id: '12', row });
    expect(html).toContain('<title>Atlas | Cluzn</title>');
    expect(html).toContain('Repaid 28 loans, 412.50 USDG in all. Score 315 of 1,000.');
    expect(html).toContain('content="https://site.test/api/og/agent/12"');
    expect(html).toContain('<link rel="canonical" href="https://site.test/agent?id=12" />');
  });

  it('keeps a name from a stranger as text', () => {
    const name = '"><script>alert(1)</script>';
    const html = shareText({ origin: SITE, id: '12', row: { ...row, name, repaid: 0 } });
    expect(html).not.toContain('<script');
    expect(html).toContain('No loan is repaid yet.');
  });

  it('is only for programs that build previews', () => {
    const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'));
    const [program, number] = rewrites.find(
      (/** @type {any} */ { source, has }) => source === '/agent' && has,
    ).has;
    const isProgram = new RegExp(`^${program.value}$`);
    const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36 Edg/140.0';
    expect(isProgram.test(edge)).toBe(false);
    expect(isProgram.test('Twitterbot/1.0')).toBe(true);
    expect(isProgram.test('Mozilla/5.0 (compatible; Discordbot/2.0)')).toBe(true);
    expect(new RegExp(`^${number.value}$`).test('0; DROP')).toBe(false);
  });
});
