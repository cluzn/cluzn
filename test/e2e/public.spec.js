// The board, the page of an agent and the status page, as a visitor without a wallet uses them.
import { ROLES } from '../../scripts/contracts/roles.js';
import { expect, test } from './wallet.js';

/** @typedef {import('@playwright/test').Page} Page */

const ME = `0x${'ab'.repeat(20)}`;
const hash = (/** @type {number} */ n) => `0x${n.toString(16).padStart(64, '0')}`;
const TIME = '2026-12-01T10:00:00.000Z';

const agent = (/** @type {number} */ id, /** @type {string} */ name) => ({
  id: String(id),
  rank: id,
  name,
  owner: ME,
  wallet: ME,
  metadataUri: 'https://a.example/',
  active: true,
  blocked: false,
  createdAt: TIME,
  score: 107,
  record: { repaid: 2, late: 0, defaults: 0, streak: 1, volume: '37500000' },
  openDebt: '0',
  lastRepaidAt: TIME,
});

/** Answers for the list and writes down what was asked. @param {Page} page */
async function board(page) {
  /** @type {URLSearchParams[]} */
  const asked = [];
  await page.route(/\/api\/public\/agents(\?.*)?$/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    const found = query.get('search') === 'nobody' ? [] : [agent(1, '<b>Atlas</b>')];
    return route.fulfill({
      json: { deployed: true, agents: found, page: 1, pageSize: 25, total: found.length * 57 },
    });
  });
  return { last: () => Object.fromEntries(asked[asked.length - 1] ?? []) };
}

test('the board is empty until somebody registers @phone', async ({ page }) => {
  await page.goto('/board');
  await expect(page.getByText('No agents yet')).toBeVisible();
  const register = page.getByRole('link', { name: 'Register an agent' });
  await expect(register).toHaveAttribute('href', '/app/borrow#register');
});

test('the board sorts, filters, searches and turns its pages', async ({ page }) => {
  const { last } = await board(page);
  await page.goto('/board');
  // A name is text, whatever is in it.
  await expect(page.getByRole('link', { name: '<b>Atlas</b>' })).toHaveAttribute(
    'href',
    '/agent?id=1',
  );
  await page.getByRole('button', { name: 'Open debt' }).click();
  await expect.poll(last).toEqual({ sort: 'debt' });
  await page.getByRole('button', { name: 'Open debt' }).click();
  await expect.poll(last).toEqual({ sort: 'debt', order: 'asc' });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect.poll(last).toEqual({ sort: 'debt', order: 'asc', page: '2' });
  await page.getByRole('radio', { name: 'No defaults' }).click();
  await expect.poll(last).toEqual({ sort: 'debt', order: 'asc', show: 'clean' });
  await page.getByLabel('Find an agent').fill('nobody');
  await expect(page.getByText('No agent fits')).toBeVisible();

  // The address holds all of it, so the same list opens again.
  await page.reload();
  await expect(page.getByLabel('Find an agent')).toHaveValue('nobody');
  await expect(page.getByRole('radio', { name: 'No defaults' })).toBeChecked();
  await page.getByRole('button', { name: 'Show all agents' }).click();
  await expect(page.getByRole('link', { name: '<b>Atlas</b>' })).toBeVisible();
  await expect.poll(() => new URL(page.url()).search).toBe('');
});

test('the board is a list on a phone @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only for the narrow screen');
  const { last } = await board(page);
  await page.goto('/board');
  await expect(page.getByRole('list', { name: 'Agents' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('table')).toBeHidden();
  await page.getByLabel('Order by').selectOption('streak');
  await expect.poll(last).toEqual({ sort: 'streak' });
});

/** @param {Page} page */
async function onePage(page) {
  const loans = [
    { amount: '5000000', outcome: 'defaulted', counted: null },
    { amount: '12500000', outcome: 'late', counted: true },
    { amount: '25000000', outcome: 'on_time', counted: true },
  ].map((loan, i) => ({ ...loan, txHash: hash(3 - i), lineId: '4', time: TIME }));
  await page.route(/\/api\/public\/agents\/1$/, (route) =>
    route.fulfill({
      json: { agent: { ...agent(1, 'Atlas'), chainScore: 107 }, loans, loanCount: 3, lines: [] },
    }),
  );
  await page.route(/\/api\/public\/agents\/1\/profile$/, (route) =>
    route.fulfill({ json: { profile: { state: 'read', description: 'Sells <i>rain</i>' } } }),
  );
  await page.route(/\/api\/public\/agents\/1\/history/, (route) => {
    const isFirst = !route.request().url().includes('before=9-2');
    return route.fulfill({
      json: {
        events: [{ kind: isFirst ? 'loan_drawn' : 'registered', txHash: hash(8), time: TIME, lineId: '4', amount: '5000000' }], // prettier-ignore
        next: isFirst ? '9-2' : null,
      },
    });
  });
}

test('every loan is a block that leads to its transaction', async ({ page }) => {
  await onePage(page);
  await page.goto('/agent?id=1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Atlas');
  await expect(page.getByText('the score contract also says 107')).toBeVisible();
  await expect(page.getByText('Sells <i>rain</i>')).toBeVisible();

  const wall = page.getByRole('group', { name: 'Repayment wall' });
  const [first, second, third] = [0, 1, 2].map((i) => wall.getByRole('link').nth(i));
  await expect(wall.getByRole('link')).toHaveCount(3);
  await expect(first).toHaveAttribute('href', new RegExp(`/tx/${hash(1)}$`));
  const [wide, narrow] = [await first.boundingBox(), await third.boundingBox()];
  expect(wide?.width).toBeGreaterThan(narrow?.width ?? Infinity);

  // One stop for Tab, and the arrow keys from there.
  await expect(wall.locator('[tabindex="0"]')).toHaveCount(1);
  await third.focus();
  const details = page.locator('.wall-details');
  await expect(details).toContainText('Never repaid');
  await page.keyboard.press('ArrowLeft');
  await expect(second).toBeFocused();
  await expect(details).toContainText('12.50 USDG');
  await expect(details).toContainText('Repaid late');
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
  await expect(details).toContainText('Repaid on time');

  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(page.getByText('Registered', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show older' })).toBeHidden();
});

test('the first tap on a block shows the loan and stays on the page @phone', async ({
  page,
  isMobile,
  context,
}) => {
  test.skip(!isMobile, 'Only for fingers');
  await onePage(page);
  await page.goto('/agent?id=1');
  await page.getByRole('group', { name: 'Repayment wall' }).getByRole('link').nth(1).tap();
  await expect(page.locator('.wall-details')).toContainText('12.50 USDG');
  expect(context.pages()).toHaveLength(1);
});

test('an agent that does not exist leads back to the board', async ({ page }) => {
  await page.goto('/agent?id=999');
  await expect(page.getByText('There is no agent 999')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the board' })).toBeVisible();
});

test('the status page asks every contract, and says so when nobody answers @phone', async ({
  page,
  chain,
  wallet,
}) => {
  const [{ address }] = wallet.accounts;
  await chain.asAdmin('CluznPool', 'grantRole', ROLES.PAUSER_ROLE, address);
  await chain.send(address, 'CluznPool', chain.addresses.CluznPool, 'pause', []);
  await page.goto('/status');
  const row = (/** @type {string} */ name) =>
    page.locator('.services li').filter({ has: page.getByText(name, { exact: true }) });
  await expect(row('API')).toContainText('Working');
  await expect(row('Assistant')).toContainText('Not started');
  await expect(row('CluznPool')).toContainText('Paused');
  await expect(row('CluznRegistry')).toContainText('Running');
  await expect(row('CluznToken')).toContainText('Cannot be paused');
  await page.route('**/api/public/status', (route) => route.abort());
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(row('API')).toContainText('Down');
  await expect(row('Database')).toContainText('Not known');
});
