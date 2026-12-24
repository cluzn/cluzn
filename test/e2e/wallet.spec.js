import { NAME, OURS, connect, expect, test, walletButton } from './wallet.js';

/** @param {import('@playwright/test').Page} page */
const whoAmI = async (page) => (await (await page.request.get('/api/auth/me')).json()).address;
/** @param {import('@playwright/test').Page} page */
const panel = (page) => page.getByRole('dialog', { name: 'Your wallet' });
/** @param {import('@playwright/test').Page} page */
const signedIn = (page) => panel(page).getByText('Signed in', { exact: true });

test('connects, signs in, survives a reload and disconnects @phone', async ({ page, wallet }) => {
  await page.goto('/board');
  await connect(page);
  await expect(await walletButton(page)).toContainText(wallet.short);
  await (await walletButton(page)).click();
  await expect(panel(page)).toContainText(wallet.address);
  await expect(panel(page)).toContainText('1.5000');
  // No token has an address yet. That is a dash, not a zero.
  await expect(panel(page)).toContainText('USDG–');

  await panel(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(signedIn(page)).toBeVisible();
  expect(await whoAmI(page)).toBe(wallet.address.toLowerCase());
  const [cookie] = await page.context().cookies();
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });

  wallet.asked.length = 0;
  await page.reload();
  await expect(await walletButton(page)).toContainText(wallet.short);
  await expect(await walletButton(page)).toHaveAttribute('data-state', 'signedIn');
  expect(wallet.asked).not.toContain('eth_requestAccounts');
  expect(wallet.asked).not.toContain('personal_sign');

  await (await walletButton(page)).click();
  await panel(page).getByRole('button', { name: 'Disconnect' }).click();
  await expect(await walletButton(page)).toContainText('Connect wallet');
  await expect.poll(() => whoAmI(page)).toBeNull();
  await page.reload();
  await expect(await walletButton(page)).toContainText('Connect wallet');
});

test('ends the session at once when the account is switched', async ({ page, wallet }) => {
  await page.goto('/app/lend');
  await connect(page);
  await (await walletButton(page)).click();
  await panel(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(signedIn(page)).toBeVisible();
  await wallet.setAccount(1);
  await expect(panel(page)).toContainText(wallet.address);
  await expect(panel(page).getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect.poll(() => whoAmI(page)).toBeNull();
  await panel(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(signedIn(page)).toBeVisible();
  expect(await whoAmI(page)).toBe(wallet.address.toLowerCase());
});

test('switches a wallet that is on another network, and adds ours if needed', async ({
  page,
  wallet,
}) => {
  await page.goto('/board');
  await connect(page);
  await expect(await walletButton(page)).toContainText(wallet.short);
  wallet.known.delete(OURS);
  await wallet.setChain(1);
  await expect(await walletButton(page)).toContainText('Switch to Robinhood Chain');

  wallet.refuses.add('wallet_addEthereumChain');
  await (await walletButton(page)).click();
  await expect(page.locator('.toast')).toContainText('You cancelled it. Nothing was sent.');
  await expect(panel(page)).toContainText('Another network');
  await expect(panel(page).getByRole('button', { name: 'Disconnect' })).toBeVisible();
  await page.keyboard.press('Escape');

  wallet.refuses.clear();
  await (await walletButton(page)).click();
  await expect(await walletButton(page)).toContainText(wallet.short);
  expect(wallet.asked).toContain('wallet_addEthereumChain');
  expect(wallet.chainId).toBe(OURS);
});

test('takes no for an answer', async ({ page, wallet }) => {
  await page.goto('/board');
  wallet.refuses.add('eth_requestAccounts').add('wallet_requestPermissions');
  await connect(page);
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await expect(await walletButton(page)).toContainText('Connect wallet');

  wallet.refuses.clear();
  await connect(page);
  wallet.refuses.add('personal_sign');
  await (await walletButton(page)).click();
  await panel(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.toast')).toContainText('You cancelled it. Nothing was sent.');
  expect(await whoAmI(page)).toBeNull();
  wallet.refuses.clear();
  await panel(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(signedIn(page)).toBeVisible();
});

test('notices when the wallet itself disconnects, in every tab', async ({ page, wallet }) => {
  const second = await page.context().newPage();
  await Promise.all([page.goto('/board'), second.goto('/app/lend')]);
  await connect(page);
  await expect(await walletButton(page)).toContainText(wallet.short);
  await expect(await walletButton(second)).toContainText(wallet.short);
  await (await walletButton(page)).click();
  await panel(page).getByRole('button', { name: 'Sign in' }).click();
  await expect(await walletButton(second)).toHaveAttribute('data-state', 'signedIn');

  await wallet.lock();
  await expect(await walletButton(page)).toContainText('Connect wallet');
  await expect(await walletButton(second)).toContainText('Connect wallet');
  await expect.poll(() => whoAmI(page)).toBeNull();
});

test.describe('when Reown cannot be reached', () => {
  test.use({ reown: false });
  test('installed wallets still connect @phone', async ({ page, wallet }) => {
    await page.goto('/board');
    await (await walletButton(page)).click();
    const list = page.getByRole('dialog', { name: 'Connect a wallet' });
    await expect(list).toContainText('Phone wallets are not available right now');
    wallet.refuses.add('eth_requestAccounts').add('wallet_requestPermissions');
    await list.getByRole('button', { name: NAME }).click();
    await expect(list).toContainText('You cancelled it. Nothing was sent.');
    wallet.refuses.clear();
    await list.getByRole('button', { name: NAME }).click();
    await expect(await walletButton(page)).toContainText(wallet.short);
  });
});

test.describe('when only the relay is down', () => {
  test.use({ relay: false });
  test('says so instead of showing an empty code', async ({ page, wallet }) => {
    await page.goto('/board');
    await (await walletButton(page)).click();
    await page.locator('w3m-modal').getByText('WalletConnect', { exact: true }).click();
    const list = page.getByRole('dialog', { name: 'Connect a wallet' });
    await expect(list).toContainText('Phone wallets are not available right now');
    await list.getByRole('button', { name: NAME }).click();
    await expect(await walletButton(page)).toContainText(wallet.short);
  });
});

test('connects a wallet that cannot switch the network by itself', async ({ page, wallet }) => {
  wallet.chainId = 1;
  wallet.lacks.add('wallet_switchEthereumChain');
  await page.goto('/board');
  await connect(page);
  await expect(await walletButton(page)).toContainText('Switch to Robinhood Chain');
  // The visitor changes it in the wallet, and the page notices.
  await wallet.setChain(OURS);
  await expect(await walletButton(page)).toContainText(wallet.short);
});
