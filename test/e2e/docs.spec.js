// Documentation, API keys and the live section of the home page, as a visitor uses them.
import { connect, expect, test } from './wallet.js';

test('finds a part of the docs and leads to it @phone', async ({ page }) => {
  await page.goto('/docs');
  await page.getByLabel('Search the docs').fill('claude desktop');
  const results = page.locator('.docs-results');
  await expect(results.getByRole('link').first()).toHaveText('For agents: MCP: Claude Desktop');
  await results.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/docs\/mcp#claude-desktop$/);
  await expect(page.locator('#claude-desktop')).toBeInViewport();
  await page.getByLabel('Search the docs').fill('zebra');
  await expect(page.getByText('Nothing fits. Try another word.')).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('has a menu of all pages that opens on a phone @phone', async ({ page, isMobile }) => {
  await page.goto('/docs/lines');
  const menu = page.getByRole('navigation', { name: 'Documentation' });
  const link = menu.getByRole('link', { name: 'Risks', exact: true });
  if (isMobile) {
    await expect(link).toBeHidden();
    await menu.getByText('All pages').click();
  }
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Risks' })).toBeVisible();
});

test('copies an example as it is shown', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/docs/mcp');
  const example = page.locator('.code').first();
  await example.getByRole('button', { name: 'Copy' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^claude mcp add --transport http cluzn http.*\/api\/mcp$/);
});

test('serves a map and the Markdown of a page', async ({ request }) => {
  const map = await request.get('/llms.txt');
  expect(await map.text()).toMatch(/^# Cluzn/);
  const page = await request.get('/docs/risks.md');
  expect(await page.text()).toMatch(/^# Risks/);
});

test('creates a key that works, shows it once, and revokes it @phone', async ({
  page,
  wallet,
  request,
  chainPort,
}) => {
  await page.goto('/app/keys');
  await connect(page);
  await page.getByLabel('Name of the key').fill('Atlas <b>');
  await page.getByRole('button', { name: 'Create key' }).click();
  const secret = await page.locator('.key-secret code').innerText();
  expect(secret).toMatch(/^clz_[\w-]{43}$/);
  // Signing in is a message. No transaction is asked for.
  expect(wallet.asked).toContain('personal_sign');
  expect(wallet.asked).not.toContain('eth_sendTransaction');

  const row = page.getByRole('row', { name: /Atlas <b>/ });
  await expect(row).toContainText(secret.slice(0, 10));
  await expect(row).toContainText('Never');
  const use = () =>
    request.get('/api/v1/tools/cluzn_gpu_prices', {
      headers: { authorization: `Bearer ${secret}`, 'x-test-chain': chainPort },
    });
  expect((await use()).status()).toBe(200);

  await page.reload();
  await expect(row).toContainText('just now');
  await expect(page.getByText(secret)).toHaveCount(0);
  await row.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke key' }).click();
  await expect(row).toContainText('Revoked');
  expect((await use()).status()).toBe(401);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('shows live answers on the home page @phone', async ({ page, wallet }) => {
  expect(wallet).toBeTruthy();
  await page.goto('/');
  await page.locator('[data-tool]').first().scrollIntoViewIfNeeded();
  const panel = page.locator('.tool-panel');
  await expect(panel).toContainText('"pool": {');
  await page.getByRole('button', { name: 'cluzn_prepare_transaction' }).click();
  await expect(panel).toContainText('"title": "Register agent"');
  await expect(panel).toContainText('"signed": false');
  // Nobody is registered on this chain, and the answer says so.
  await page.getByRole('button', { name: 'cluzn_agent_record' }).click();
  await expect(panel).toContainText('There is no agent with number 1.');
});
