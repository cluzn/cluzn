// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TOOLS } from '../../server/tools/index.js';
import { EMPTY_RECORD, recordDefault, recordRepayment } from '../../src/domain/score.js';
import { formatExact } from '../../src/lib/money.js';
import { passQuestion, takeQuestion } from '../../src/lib/question.js';
import { setupAsk } from '../../src/pages/home/ask.js';
import { setupCost } from '../../src/pages/home/cost.js';
import { HEIGHT, ROWS, bend, feeLanes, rowsPerArm } from '../../src/pages/home/fees-lanes.js';
import { priceTable, readGpus, rowsFor } from '../../src/pages/home/gpu-data.js';
import { setupGpu } from '../../src/pages/home/gpu.js';
import { explainChange } from '../../src/pages/home/score-words.js';
import { setupScore } from '../../src/pages/home/score.js';
import { EXAMPLES, localSetup, remoteSetup, toolRequest } from '../../src/pages/home/tools-data.js';
import { setupTools } from '../../src/pages/home/tools.js';
import { homeMeta } from '../../vite/home-meta.js';

const html = readFileSync('src/pages/index.html', 'utf8');
const $ = (/** @type {string} */ selector) =>
  /** @type {HTMLElement} */ (document.querySelector(selector));
const $$ = (/** @type {string} */ selector) =>
  /** @type {HTMLElement[]} */ ([...document.querySelectorAll(selector)]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  document.body.innerHTML = /<main[\s\S]*<\/nav>/.exec(html)?.[0] ?? '';
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      /** @param {(entries: object[]) => void} call */
      constructor(call) {
        this.call = call;
      }
      observe() {
        this.call([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
});

describe('what would I pay', () => {
  const value = (/** @type {string} */ name) => $(`[data-cost="${name}"]`).textContent;
  const type = (/** @type {string} */ text) => {
    const input = /** @type {HTMLInputElement} */ ($('.cost .field-input'));
    input.value = text;
    input.dispatchEvent(new Event('input'));
  };
  const slide = () => /** @type {HTMLInputElement} */ ($('.cost-slider'));
  const pick = (/** @type {number} */ index) => $$('.cost [role="radio"]')[index].click();

  it('starts with five dollars, like the text without JavaScript', async () => {
    const written = value('repay');
    setupCost();
    await settle();
    expect(['receive', 'fee', 'repay'].map(value)).toEqual(['5.00', '0.10', '5.10']);
    expect(written).toBe('5.10');
    expect($('[data-cost-source]').textContent).toContain('Default terms.');
  });

  it('shows every digit, so that the sum adds up', () => {
    setupCost();
    type('1.234567');
    expect(['receive', 'fee', 'repay'].map(value)).toEqual(['1.234567', '0.024692', '1.259259']);
  });

  it('keeps the slider and the field together', () => {
    setupCost();
    type('7');
    expect(slide().value).toBe('7');
    slide().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(value('receive')).toBe('8.00');
    slide().value = '3.4';
    slide().dispatchEvent(new Event('input'));
    expect(value('receive')).toBe('3.00');
  });

  it('respects the largest line of each way and remembers what was asked for', () => {
    setupCost();
    type('40');
    expect(value('repay')).toBe('–');
    expect($('.cost .field-error').textContent).toBe('A starter line goes from 1 to 10 USDG.');
    pick(1);
    expect(value('receive')).toBe('40.00');
    pick(2);
    expect(value('receive')).toBe('25.00');
    expect($('[data-cost-backing]').textContent).toContain('half of the CLZN is burnt');
    pick(3);
    expect(value('receive')).toBe('40.00');
  });
});

describe('GPU desk', () => {
  const gpu = {
    name: 'One',
    pricePerHour: '2000000',
    updatedAt: '2026-12-24T10:00:00Z',
    enabled: true,
  };
  const answer = (/** @type {unknown} */ body, status = 200) =>
    vi.stubGlobal('fetch', async () => Response.json(body, { status }));

  it('leaves out models that are incomplete or switched off', () => {
    const gpus = [gpu, null, { ...gpu, enabled: false }, { ...gpu, pricePerHour: '0' }];
    gpus.push({ ...gpu, pricePerHour: '1.5' }, { ...gpu, updatedAt: 'soon' }, { ...gpu, name: '' });
    expect(readGpus({ gpus }).gpus).toHaveLength(1);
    for (const nothing of [null, {}, { gpus: 'x' }]) expect(readGpus(nothing).gpus).toEqual([]);
  });

  it('stands as high as the price', () => {
    expect([1n, 50n, 100n].map((price) => rowsFor(price, 100n))).toEqual([1, 12, 24]);
    expect(priceTable(2_000_000n, readGpus({}).terms)[1]).toEqual({
      days: 90,
      costs: [20_600_000n, 103_000_000n, 412_000_000n],
    });
  });

  it('draws nothing without data', async () => {
    for (const [body, status] of [
      [{ gpus: [] }, 200],
      [{ error: { code: 'not_found' } }, 404],
    ]) {
      answer(body, Number(status));
      await setupGpu();
      expect($('[data-gpu]').textContent?.trim()).toBe('GPU prices open with the desk.');
      expect($('.gpu-column')).toBeNull();
    }
  });

  it('shows the panel of the column that has the focus', async () => {
    answer({ gpus: [gpu, { ...gpu, name: 'Two', pricePerHour: '4000000' }] });
    await setupGpu();
    expect($('.gpu-panel h3').textContent).toBe('One');
    $$('.gpu-column')[1].focus();
    expect($('.gpu-panel h3').textContent).toBe('Two');
    expect($('.gpu-table tbody td').textContent).toBe('40.00');
  });
});

describe('a record you can read', () => {
  const loan = { principal: 10_000_000n, heldFor: 864_000 };

  it('names the rules that moved the score', () => {
    const one = recordRepayment(EMPTY_RECORD, { ...loan, onTime: true });
    expect(explainChange(EMPTY_RECORD, one)).toBe(
      '+20 for a loan repaid, +10 for the dollars, +30 for the streak.',
    );
    expect(explainChange(one, recordRepayment(one, { ...loan, onTime: false }))).toBe(
      '+20 for a loan repaid, +10 for the dollars, −30 for the streak that ended, −25 for being late.',
    );
    const lost = recordDefault(one);
    expect(explainChange(one, lost)).toBe(
      '−30 for the streak that ended. Then the score is halved.',
    );
    expect(explainChange(lost, recordDefault(lost))).toBe(
      'Every default means the score is halved.',
    );
    expect(explainChange(lost, recordRepayment(lost, { ...loan, onTime: true }))).toMatch(
      /The sum is halved for the default\.$/,
    );
  });

  it('writes one line for every press and starts again from nothing', () => {
    setupScore();
    const [onTime, late, lost, again] = $$('.score-actions button');
    for (const press of [onTime, onTime, late, lost]) press.click();
    // 60, 120, then 60 + 30 - 25 = 65, then 32 after the halving.
    expect($$('.ledger-score').map((place) => place.textContent)).toEqual([
      '32',
      '65',
      '120',
      '60',
    ]);
    expect($('[data-score-number]').textContent).toBe('32');
    again.click();
    expect($('[data-score-number]').textContent).toBe('0');
    expect($$('.ledger-score')).toHaveLength(0);
  });
});

describe('ask', () => {
  it('writes an example into the field and refuses an empty question', () => {
    setupAsk();
    const input = /** @type {HTMLInputElement} */ ($('.ask-form input'));
    $('.ask-form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect($('.ask-form .field-error').textContent).toBe('Write a question first.');
    expect(sessionStorage).toHaveLength(0);
    $('[data-ask-example] button').click();
    expect(input.value).toBe('What would 25 USDG cost me for 30 days?');
    // Without a name the text can never end up in the address.
    expect(input.name).toBe('');
  });

  it('hands a question over once', () => {
    passQuestion('How much?');
    expect(takeQuestion()).toBe('How much?');
    expect(takeQuestion()).toBe('');
  });
});

describe('seven functions', () => {
  it('lists exactly the functions there are requests for', () => {
    expect($$('[data-tool]').map((item) => item.dataset.tool)).toEqual(Object.keys(EXAMPLES));
    expect(Object.keys(EXAMPLES)).toHaveLength(7);
  });

  it('shows only requests that the functions accept', () => {
    for (const { name, inputSchema } of TOOLS) {
      expect(inputSchema.safeParse(EXAMPLES[name]), name).toMatchObject({ success: true });
    }
  });

  it('writes requests and configurations that can be read back', () => {
    const text = toolRequest('https://site.test', 'cluzn_quote_line');
    expect(JSON.parse(/-d '(.*)'/.exec(text)?.[1] ?? '')).toEqual({ amount: '5' });
    expect(JSON.parse(remoteSetup('https://site.test')).mcpServers.cluzn.url).toBe(
      'https://site.test/api/mcp',
    );
    expect(JSON.parse(localSetup('https://site.test')).mcpServers.cluzn).toMatchObject({
      command: 'node',
      env: { CLUZN_URL: 'https://site.test' },
    });
  });

  it('shows what the API answers, also when it says no, and asks for it once', async () => {
    const error = {
      code: 'not_found',
      message: 'There is no agent with number 1.',
      requestId: 'a',
    };
    const fetch = vi.fn(async (/** @type {string} */ path) =>
      path.endsWith('_agent_record')
        ? Response.json({ error }, { status: 404 })
        : Response.json({ block: 12 }),
    );
    vi.stubGlobal('fetch', fetch);
    setupTools();
    await settle();
    await settle();
    expect($('.tool-panel').textContent).toContain('"block": 12');
    const [first, , record] = $$('[data-tool] h3 button');
    for (const control of [record, first, record]) {
      control.click();
      await settle();
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect($('.tool-panel').textContent).toContain('"There is no agent with number 1."');
  });

  it('asks again after a failure that will pass', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ error: { code: 'x', message: 'Later.', requestId: 'a' } }, { status: 503 }),
    );
    vi.stubGlobal('fetch', fetch);
    setupTools();
    await settle();
    expect($('.tool-panel').textContent).toContain('Later.');
    $$('[data-tool] h3 button')[0].click();
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('split of the fees', () => {
  it('gives each share its rows', () => {
    expect(rowsPerArm([5000, 2000, 3000])).toEqual([10, 4, 6]);
    expect(rowsPerArm([3333, 3333, 3334])).toEqual([7, 6, 7]);
    expect(rowsPerArm([9990, 10, 0])).toEqual([19, 1, 0]);
    expect(rowsPerArm([10_000, 0, 0])).toEqual([20, 0, 0]);
  });

  it('keeps the arms apart and inside the drawing', () => {
    const { lanes, centres } = feeLanes([5000, 2000, 3000]);
    expect(lanes).toHaveLength(ROWS);
    expect(new Set(lanes.map(({ to }) => to)).size).toBe(ROWS);
    expect(Math.max(...lanes.map(({ to }) => to))).toBeLessThan(HEIGHT);
    // The same places that fees.css gives the labels before the script runs.
    expect(centres.map((at) => (at * 100).toFixed(1))).toEqual(['17.9', '57.1', '89.3']);
    expect([-1, 0, 0.5, 1, 2].map(bend)).toEqual([0, 0, 0.5, 1, 1]);
  });
});

describe('the page itself', () => {
  it('has a mark for each of the thirteen sections, in order', () => {
    const marks = $$('[data-progress] a').map((link) => link.getAttribute('href')?.slice(1));
    expect(marks).toEqual($$('main > section').map((section) => section.id));
    expect(marks).toHaveLength(13);
  });

  it('has one h1, no skipped levels, and titles that link to their own section', () => {
    const levels = $$('h1, h2, h3').map((title) => Number(title.tagName[1]));
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    for (const [i, level] of levels.entries()) expect(level - (levels[i - 1] ?? 0)).toBeLessThan(2);
    for (const link of $$('.title-link')) {
      expect(link.getAttribute('href')).toBe(`#${link.closest('section')?.id}`);
    }
  });

  it('lists every contract that has an address', () => {
    const names = readFileSync('src/config/addresses.js', 'utf8').match(/Cluzn\w+(?=: null)/g);
    expect($$('[data-contract]').map((place) => place.dataset.contract)).toEqual([
      ...new Set(names),
    ]);
  });
});

describe('meta tags', () => {
  const page = { title: 'A "title"', description: 'Words </script>' };

  it('gives full addresses and data that cannot close its script', () => {
    const tags = homeMeta({ ...page, siteUrl: 'https://site.test/x', links: ['https://x.test'] });
    expect(tags).toContain('content="https://site.test/og.png"');
    expect(tags).toContain('A &quot;title&quot;');
    const data = /ld\+json">(.*?)<\/script>/.exec(tags)?.[1] ?? '';
    const graph = JSON.parse(data)['@graph'];
    expect(graph.map((/** @type {any} */ item) => item['@type'])).toEqual([
      'WebSite',
      'Organization',
    ]);
    expect(graph[0].description).toBe(page.description);
  });

  it('leaves out what needs an address when there is none', () => {
    expect(homeMeta(page)).not.toMatch(/og:url|og:image|canonical|ld\+json/);
  });
});

describe('formatExact', () => {
  it('keeps every digit and at least two', () => {
    const shown = [5_100_000n, 1_259_259n, 0n, 1_234_000_000n].map((value) =>
      formatExact(value, 6),
    );
    expect(shown).toEqual(['5.10', '1.259259', '0.00', '1,234.00']);
  });
});
