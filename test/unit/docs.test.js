// The documentation: every page is built, nothing leads nowhere, and what it says is what the code does.
import { readFileSync } from 'node:fs';
import { robinhood } from 'viem/chains';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../server/limits.js';
import { TOOLS } from '../../server/tools/index.js';
import { listAddresses } from '../../src/config/addresses.js';
import { findParts } from '../../src/pages/docs/find.js';
import { bodyOf, filesOf, headOf, readDocs } from '../../vite/docs/index.js';

const SITE = 'https://site.test';
const docs = readDocs({ root: process.cwd(), site: SITE, chain: robinhood });
const files = filesOf(docs, SITE);
/** @param {string} address */
const textOf = (address) => files[`${address}.md`];

describe('the documentation', () => {
  it('has eleven pages in order', () => {
    expect(docs.map(({ title }) => title)).toEqual([
      'Start here',
      'Borrow your first 5 USDG',
      'Lend',
      'The four ways to a line',
      'Score and record',
      'GPU desk',
      'For agents: MCP',
      'REST API',
      'Contracts and roles',
      'Risks',
      'Questions',
    ]);
  });

  it('leaves no placeholder, no address of this computer and no loud words', () => {
    for (const doc of docs) {
      const all = `${headOf(doc)}${bodyOf(docs, doc)}${textOf(doc.address)}`;
      expect(all, doc.address).not.toMatch(/\{\{|\}\}|undefined|\[object/);
      expect(all, doc.address).not.toMatch(/localhost:5173/);
      expect(textOf(doc.address), doc.address).not.toMatch(/—|seamless|revolution|unlock the/i);
    }
  });

  it('says on the first page what Cluzn is, in at most 150 words', () => {
    const words = textOf('/docs').split('## ')[0].replace(/^# .*/, '').trim().split(/\s+/);
    expect(words.length).toBeLessThanOrEqual(150);
    expect(textOf('/docs')).toContain('have not been audited');
  });

  it('has a table and a real answer for each function', () => {
    const page = textOf('/docs/mcp');
    for (const { name } of TOOLS) {
      expect(page).toContain(`### ${name}`);
      const answer = JSON.parse(readFileSync(`examples/answers/${name}.json`, 'utf8'));
      expect(answer.ok).toBe(true);
      expect(answer.source.length).toBeGreaterThan(0);
    }
    expect(page).toContain(`claude mcp add --transport http cluzn ${SITE}/api/mcp`);
  });

  it('names the limits of the server', () => {
    const { perIp, perKey } = LIMITS.tools;
    for (const address of ['/docs/mcp', '/docs/api']) {
      expect(textOf(address)).toContain(String(perIp));
      expect(textOf(address)).toContain(Number(perKey).toLocaleString('en-US'));
    }
  });

  it('names every contract with its address', () => {
    const page = textOf('/docs/contracts');
    const all = listAddresses(robinhood.id);
    expect(all.length).toBeGreaterThan(16);
    for (const { name, address } of all) expect(page.includes(address), name).toBe(true);
  });

  it('has a map for language models that leads to every page', () => {
    const map = files['/llms.txt'];
    expect(map).toMatch(/^# Cluzn\n\n> /);
    for (const { address } of docs) expect(map).toContain(`(${SITE}${address}.md)`);
    expect(map.length).toBeLessThan(4_000);
  });
});

describe('the search', () => {
  const parts = JSON.parse(files['/docs/search.json']);

  it('finds the right part first', () => {
    /** @type {[string, RegExp][]} */
    const wanted = [
      ['claude desktop', /^\/docs\/mcp#/],
      ['guardian', /^\/docs\/contracts/],
      ['late', /^\/docs\/(score|questions|borrow)/],
      ['seat clzn', /^\/docs\/(lines|questions)/],
    ];
    for (const [question, address] of wanted) {
      expect(findParts(parts, question)[0]?.address, question).toMatch(address);
    }
  });

  it('needs every word, ignores case, and takes no word as a pattern', () => {
    expect(findParts(parts, 'GUARDIAN')).toEqual(findParts(parts, 'guardian'));
    expect(findParts(parts, 'guardian zebra')).toEqual([]);
    expect(findParts(parts, '.*(')).toEqual([]);
    expect(findParts(parts, '  ')).toEqual([]);
  });
});
