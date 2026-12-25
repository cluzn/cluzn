import { expect, test } from '@playwright/test';

/** @typedef {{ lcp: number, moved: number, long: { from: number, time: number }[] }} Notes */

/** What Google calls a slow phone: 150 ms to every answer, 1.6 Mbit/s, a processor four times slower. */
const NETWORK = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};
const RUNS = 3;

/** One number that a neighbour on this computer cannot spoil. @param {number[]} list */
const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];

test('the home page is quick on a slow phone, and nothing jumps', async ({ browser }) => {
  const results = [];
  for (let run = 0; run < RUNS; run += 1) {
    const context = await browser.newContext({
      viewport: { width: 412, height: 823 },
      deviceScaleFactor: 1.75,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const tools = await context.newCDPSession(page);
    await tools.send('Network.enable');
    await tools.send('Network.emulateNetworkConditions', NETWORK);
    await tools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      /** @type {Notes} */
      const notes = { lcp: 0, moved: 0, long: [] };
      Object.assign(window, { notes });
      /** @param {string} type @param {(entry: any) => void} note */
      const watch = (type, note) =>
        new PerformanceObserver((list) => list.getEntries().forEach(note)).observe({
          type,
          buffered: true,
        });
      watch('largest-contentful-paint', ({ startTime }) => (notes.lcp = startTime));
      watch('layout-shift', ({ value, hadRecentInput }) => {
        if (!hadRecentInput) notes.moved += value;
      });
      watch('longtask', ({ startTime, duration }) =>
        notes.long.push({ from: startTime, time: duration }),
      );
    });
    await page.goto('/', { waitUntil: 'load' });
    const loaded = await page.evaluate(() => performance.now());
    // The scene starts in this time.
    await page.waitForTimeout(5000);
    const read = () =>
      page.evaluate(() => /** @type {Notes} */ (/** @type {any} */ (window).notes));
    const { lcp } = await read();
    const height = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < height; y += 500) {
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(250);
    }
    const { moved, long } = await read();
    const longest = Math.max(
      0,
      ...long.filter(({ from }) => from > loaded).map(({ time }) => time),
    );
    results.push({ lcp, moved, longest });
    await context.close();
  }
  console.log(results);
  expect(middle(results.map(({ lcp }) => lcp))).toBeLessThan(2500);
  expect(Math.max(...results.map(({ moved }) => moved))).toBeLessThan(0.05);
  expect(middle(results.map(({ longest }) => longest))).toBeLessThanOrEqual(200);
});
