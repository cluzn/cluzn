// Who cannot use a mouse, needs large text or does not want things to move.
import { AxeBuilder } from '@axe-core/playwright';
import { usd } from '../chain/local.js';
import { PAGES } from '../../vite/pages.js';
import { expect, test, walletButton } from './wallet.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

const DAY = 86_400;
const MOST = 2n ** 255n;
/** Every page there is, so that a new one is looked at without being added here. */
const PATHS = [...Object.keys(PAGES).map((path) => path.replace(':id', '1')), '/nothing-here'];

/** Pages that are built differently on a phone. The others only become narrow. */
const ON_A_PHONE = new Set(['/', '/app/borrow', '/compute', '/board', '/ask', '/docs']);

/** @param {Page} page */
async function serious(page) {
  // The wallet window belongs to Reown and is left out. It stays closed here.
  const { violations } = await new AxeBuilder({ page })
    .exclude('w3m-modal')
    // The large name behind the footer is a picture made of letters, and hidden from screen readers.
    .exclude('.footer-word[aria-hidden="true"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`);
}

for (const path of PATHS) {
  const phone = ON_A_PHONE.has(path) ? ' @phone' : '';
  test(`${path} has no serious problem, and breaks no rule of its own${phone}`, async ({
    page,
    wallet: _wallet,
  }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      /** @type {string[]} */
      const seen = [];
      Object.assign(window, { refused: seen });
      document.addEventListener('securitypolicyviolation', ({ effectiveDirective, blockedURI }) =>
        seen.push(`${effectiveDirective} ${blockedURI}`),
      );
    });
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    // Whatever appears while scrolling has to be there before it is judged.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(900);
    expect(await serious(page)).toEqual([]);
    const refused = await page.evaluate(() => /** @type {any} */ (window).refused);
    // The statistics of Reown, which stay switched off this way.
    expect(refused.filter((/** @type {string} */ text) => !text.includes('//pulse.'))).toEqual([]);
  });

  test(`${path} works at 200%`, async ({ page, wallet: _wallet }) => {
    // A window of 1280 by 800 that is zoomed to 200% has room for this much.
    await page.setViewportSize({ width: 640, height: 400 });
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await page.waitForLoadState('load');
    const wide = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    expect(wide).toBeLessThanOrEqual(0);
    // What stays on the screen must leave room to read.
    const taken = await page.evaluate(() => {
      window.scrollTo(0, 600);
      return [...document.querySelectorAll('body > header, .rail')]
        .filter((node) => ['fixed', 'sticky'].includes(getComputedStyle(node).position))
        .reduce((sum, node) => sum + node.getBoundingClientRect().height, 0);
    });
    expect(taken).toBeLessThan(200);
  });
}

/** Goes there with the Tab key alone. @param {Page} page @param {Locator} goal @param {string} [key] */
async function tabTo(page, goal, key = 'Tab') {
  await expect(goal.first()).toBeVisible();
  for (let i = 0; i < 90; i += 1) {
    if (await goal.first().evaluate((node) => node.matches(':focus'))) return;
    await page.keyboard.press(key);
  }
  throw new Error(`The Tab key does not reach ${goal}`);
}
/** @param {Page} page @param {Locator} goal */
async function press(page, goal) {
  await tabTo(page, goal);
  // Whoever goes by keyboard has to see where they are.
  const outline = await goal.first().evaluate((node) => {
    const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(node);
    return (outlineStyle !== 'none' && outlineWidth !== '0px') || boxShadow !== 'none';
  });
  expect(outline, `${goal} shows its focus`).toBe(true);
  await page.keyboard.press('Enter');
}

test('borrows and repays without a mouse, and the score grows', async ({ page, wallet, chain }) => {
  test.setTimeout(120_000);
  const [me, other] = wallet.accounts.map(({ address }) => address);
  const { usdg, CluznPool, CluznInvite } = chain.addresses;
  for (const who of [me, other]) {
    await chain.giveUsdg(who, 1_000);
    for (const spender of [CluznPool, CluznInvite]) {
      await chain.send(who, 'TestUSDG', usdg, 'approve', [spender, MOST]);
    }
  }
  await chain.send(other, 'CluznPool', CluznPool, 'deposit', [usd(500), other]);
  const main = page.locator('#main');
  const dialog = page.getByRole('dialog');
  /** @param {string} action @param {string} result */
  const confirm = async (action, result) => {
    await press(page, dialog.getByRole('button', { name: action, exact: true }));
    await expect(page.getByRole('dialog', { name: result })).toBeVisible();
    // The focus is already on the way out.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  };

  await page.goto('/app/borrow');
  // The first stop leads past the menu.
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAttribute('href', '#main');
  await press(page, await walletButton(page));
  await expect(page.locator('w3m-modal').getByText('Test Wallet')).toBeVisible();
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    const text = await page.evaluate(() => {
      let node = document.activeElement;
      while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement;
      return node?.textContent + (node?.getAttribute('name') ?? '');
    });
    if (text.includes('Test Wallet')) {
      await page.keyboard.press('Enter');
      break;
    }
  }
  await expect(await walletButton(page)).toContainText(wallet.short);

  await tabTo(page, page.getByLabel('Agent name'));
  await page.keyboard.type('Atlas');
  await press(page, main.getByRole('button', { name: 'Register agent' }));
  await confirm('Register agent', 'Registered Atlas');

  await chain.send(other, 'CluznInvite', CluznInvite, 'invite', [1n, usd(20), MOST]);
  await page.reload();
  const card = page.getByRole('article', { name: 'Line 1' }).first();
  await press(page, card.getByRole('button', { name: 'Draw USDG' }));
  await tabTo(page, dialog.getByLabel('Amount', { exact: true }));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('10');
  await confirm('Draw USDG', 'Drew 10.00 USDG');
  await expect(card).toContainText('Debt10.20 USDG');
  // Back where the button was, not at the start of the page.
  await expect(page.locator('body:focus')).toHaveCount(0);

  const before = await chain.client.readContract({
    address: chain.addresses.CluznScore,
    abi: chain.artifacts.CluznScore.abi,
    functionName: 'scoreOf',
    args: [1n],
  });
  expect(before).toBe(0n);
  await chain.wait(DAY + 60);
  await page.reload();
  await expect(main).toContainText(/score\s*0/i);
  await press(page, card.getByRole('button', { name: 'Repay USDG' }));
  await confirm('Repay USDG', 'Repaid 10.20 USDG');
  // 20 for the loan, 10 for the dollars and 30 for the first in a row.
  await expect(main).toContainText(/score\s*60/i);
});

test('moves nothing for somebody who asked for that', async ({ page, wallet: _wallet }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of ['/', '/app/borrow', '/board', '/compute', '/docs']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await page.waitForTimeout(500);
    const moving = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((animation) => {
          const { duration, iterations } = animation.effect?.getTiming() ?? {};
          return (
            animation.playState === 'running' && (Number(duration) > 200 || iterations === Infinity)
          );
        })
        .map((animation) => {
          const { target } = /** @type {KeyframeEffect} */ (animation.effect);
          return `${target?.nodeName}.${target?.getAttribute('class')}`;
        }),
    );
    expect(moving, path).toEqual([]);
  }
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += 1_600) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    // A scene may take a while to appear. Then it stands still, so that two looks are the same.
    await expect
      .poll(
        async () => {
          const first = await page.screenshot({ animations: 'allow' });
          await page.waitForTimeout(500);
          return first.equals(await page.screenshot({ animations: 'allow' }));
        },
        { message: `the home page stands still at ${y}`, timeout: 20_000 },
      )
      .toBe(true);
  }
});
