// The app from the first deposit to a default, clicked through in the built site.
import { parseEther } from 'viem';
import { usd } from '../chain/local.js';
import { connect, expect, test, walletButton } from './wallet.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../chain/local.js').LocalChain} LocalChain */
/** @typedef {`0x${string}`} Hex */

const DAY = 86_400;
const MOST = 2n ** 255n;

/** Lends 500 USDG from somewhere else, and gives both accounts something to spend.
 * @param {LocalChain} chain @param {import('./wallet.js').TestWallet} wallet */
async function setup(chain, wallet) {
  const [me, other] = wallet.accounts.map(({ address }) => address);
  const { usdg, CluznPool, CluznInvite } = chain.addresses;
  for (const who of [me, other]) {
    await chain.giveUsdg(who, 1_000);
    for (const spender of [CluznPool, CluznInvite]) {
      await chain.send(who, 'TestUSDG', usdg, 'approve', [spender, MOST]);
    }
  }
  /** @param {Hex} who @param {string} name @param {string} fn @param {...unknown} args */
  const does = (who, name, fn, ...args) => chain.send(who, name, chain.addresses[name], fn, args);
  return {
    me,
    other,
    does,
    /** Agent 1 belongs to this wallet, and the second account backs a line of 20 USDG. */
    async line() {
      await does(other, 'CluznPool', 'deposit', usd(500), other);
      await does(me, 'CluznRegistry', 'register', 'Atlas', '');
      await does(other, 'CluznInvite', 'invite', 1n, usd(20), MOST);
    },
  };
}
/** @param {Page} page @param {string} path @param {{ short: string }} wallet */
async function enter(page, path, wallet) {
  await page.goto(path);
  await connect(page);
  await isIn(page, wallet);
}
/** On a phone the button is in the menu, which has to go again. @param {Page} page @param {{ short: string }} wallet */
async function isIn(page, wallet) {
  await expect(await walletButton(page)).toContainText(wallet.short);
  const menu = page.locator('.menu[open]');
  if (await menu.isVisible()) await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
}
/** Confirms the open window and waits for its result. @param {Page} page @param {string} action @param {string} result */
async function confirm(page, action, result) {
  const box = page.getByRole('dialog', { name: action });
  await expect(box).toContainText('This contract has not been audited.');
  await expect(box.getByRole('link', { name: /on the explorer/ })).toHaveAttribute(
    'href',
    /robinhoodchain|blockscout/,
  );
  await box.getByRole('button', { name: action, exact: true }).click();
  const done = page.getByRole('dialog', { name: result });
  await expect(done).toBeVisible();
  await done.getByRole('button', { name: 'Done' }).click();
  await expect(done).toBeHidden();
}
/** @param {Page} page @param {number} id */
const card = (page, id) => page.getByRole('article', { name: `Line ${id}` }).first();

test('lends, sees the risks once, and withdraws', async ({ page, wallet, chain }) => {
  await chain.giveUsdg(wallet.address, 100);
  await page.goto('/app/lend');
  await expect(page.getByText('These contracts have not been audited.')).toBeVisible();
  await connect(page);
  const lend = page.locator('#main').getByRole('button', { name: 'Lend USDG' });
  await expect(page.getByText('You can lend 100.00')).toBeVisible();
  await page.getByLabel('Amount', { exact: true }).fill('50');
  await expect(lend).toBeDisabled();
  await page.getByLabel(/I have read this/).check();
  await lend.click();

  const box = page.getByRole('dialog', { name: 'Lend USDG' });
  await expect(box).toContainText('Leaves your wallet50.00 USDG');
  await expect(box).toContainText('Shares of the pool worth 50.00 USDG');
  await confirm(page, 'Lend USDG', 'Lent 50.00 USDG');
  await expect(page.getByText('Worth now50.00 USDG')).toBeVisible();
  await expect(page.getByLabel(/I have read this/)).toBeHidden();
  // No rate before there are 14 days of records.
  await expect(page.locator('main')).not.toContainText(/APY|APR/);

  await page.getByText('Withdraw', { exact: true }).click();
  await page.getByRole('button', { name: /^Use the most/ }).click();
  await page.locator('#main').getByRole('button', { name: 'Withdraw USDG' }).click();
  await confirm(page, 'Withdraw USDG', 'Withdrew 50.00 USDG');
  const { CluznPool, usdg } = chain.addresses;
  expect(await chain.balance(CluznPool, wallet.address)).toBe(0n);
  expect(await chain.balance(usdg, wallet.address)).toBe(usd(100));
});

test('goes from an agent to a repaid loan, with a sponsor @phone', async ({
  page,
  wallet,
  chain,
}) => {
  const { me, other, does } = await setup(chain, wallet);
  await does(other, 'CluznPool', 'deposit', usd(500), other);
  await enter(page, '/app/borrow', wallet);
  await page.getByLabel('Agent name').fill('Atlas');
  await page.locator('#main').getByRole('button', { name: 'Register agent' }).click();
  await confirm(page, 'Register agent', 'Registered Atlas');

  await page.getByRole('tab', { name: 'Invite' }).click();
  await page.getByLabel('Line you ask for', { exact: true }).fill('20');
  const link = await page.locator('.share-link').textContent();
  expect(link).toBe('http://localhost:4173/app/borrow?sponsor=1&limit=20');

  await wallet.setAccount(1);
  await page.goto(link ?? '');
  await isIn(page, wallet);
  const sponsor = page.locator('#visit');
  await expect(sponsor).toContainText('You lock20.40 USDG');
  await expect(sponsor).toContainText('How you can lose it');
  await expect(sponsor).toContainText('When it comes back');
  await sponsor.getByRole('button', { name: 'Back this agent' }).click();
  await confirm(page, 'Back this agent', 'Backed Atlas with 20.40 USDG');

  await wallet.setAccount(0);
  await page.goto('/app');
  await expect(page.locator('#next')).toContainText('Atlas can draw up to 20.00 USDG');
  await page.getByRole('link', { name: 'Look at the line' }).click();
  await card(page, 1).getByRole('button', { name: 'Draw USDG' }).click();
  await page.getByRole('dialog').getByLabel('Amount', { exact: true }).fill('10');
  await expect(page.getByRole('dialog')).toContainText('0.20 USDG, paid when you repay');
  await confirm(page, 'Draw USDG', 'Drew 10.00 USDG');
  await expect(card(page, 1)).toContainText('Debt10.20 USDG');
  await expect(card(page, 1)).toContainText(/Time left29d/);

  await card(page, 1).getByRole('button', { name: 'Repay USDG' }).click();
  // The full debt is there already. A part works as well.
  await expect(page.getByRole('dialog').getByLabel('Amount', { exact: true })).toHaveValue('10.2');
  await page.getByRole('dialog').getByLabel('Amount', { exact: true }).fill('4');
  await confirm(page, 'Repay USDG', 'Repaid 4.00 USDG');
  await expect(card(page, 1)).toContainText('Debt6.20 USDG');
  await card(page, 1).getByRole('button', { name: 'Repay USDG' }).click();
  await confirm(page, 'Repay USDG', 'Repaid 6.20 USDG');
  await expect(card(page, 1)).toContainText('Open');
  await card(page, 1).getByText('History').click();
  await expect(card(page, 1).getByRole('row')).toHaveCount(6);
  expect(await chain.balance(chain.addresses.usdg, me)).toBe(usd(999.8));

  await wallet.setAccount(1);
  await page.goto('/app/borrow');
  await card(page, 1).getByRole('button', { name: 'Close the line' }).click();
  await confirm(page, 'Close the line', 'Closed line 1');
  expect(await chain.balance(chain.addresses.usdg, other)).toBe(usd(500));
});

test('shows grace and late apart, and lets anybody mark the default', async ({
  page,
  wallet,
  chain,
}) => {
  const { me, line, does } = await setup(chain, wallet);
  await line();
  await does(me, 'CluznPool', 'draw', 1n, usd(20));
  await chain.wait(31 * DAY);
  await enter(page, '/app', wallet);
  await expect(page.locator('#next')).toContainText('Repay 20.40 USDG for Atlas');
  await page.getByRole('link', { name: 'Repay now' }).click();
  await expect(card(page, 1)).toContainText('In grace');
  await expect(card(page, 1)).toContainText('Grace period ends in');
  await expect(page.getByRole('button', { name: 'Mark as defaulted' })).toHaveCount(0);

  await chain.wait(3 * DAY);
  await expect(card(page, 1).locator('.status-mark')).toHaveText('Late');
  await card(page, 1).getByRole('button', { name: 'Mark as defaulted' }).click();
  await expect(page.getByRole('dialog')).toContainText('stays on the public record');
  await confirm(page, 'Mark as defaulted', 'Marked as defaulted');
  await expect(card(page, 1).locator('.status-mark')).toHaveText('Defaulted');
});

test('moves signing to a second wallet', async ({ page, wallet, chain }) => {
  const { me, other, line } = await setup(chain, wallet);
  await line();
  await enter(page, '/app/borrow', wallet);
  await page.getByText('Let another wallet sign for it').click();
  await page.getByLabel('Address of the agent wallet').fill(other);
  await page.getByRole('button', { name: 'Propose this wallet' }).click();
  const box = page.getByRole('dialog', { name: 'Propose the agent wallet' });
  await box.getByRole('button', { name: 'Propose the agent wallet' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#register')).toContainText('has not accepted yet');

  await wallet.setAccount(1);
  await page.locator('#register').getByRole('button', { name: 'Accept signing' }).click();
  await confirm(page, 'Accept signing', 'This wallet signs for Atlas');
  await expect(card(page, 1).getByRole('button', { name: 'Draw USDG' })).toBeVisible();
  const { wallet: signer, owner } = /** @type {any} */ (
    await chain.client.readContract({
      address: chain.addresses.CluznRegistry,
      abi: chain.artifacts.CluznRegistry.abi,
      functionName: 'agent',
      args: [1n],
    })
  );
  expect([owner, signer]).toEqual([me, other]);
});

test('says why a way is closed, and saves a request for a starter line', async ({
  page,
  wallet,
  chain,
}) => {
  await (await setup(chain, wallet)).line();
  await enter(page, '/app/borrow', wallet);
  const ways = page.locator('#ways');
  await expect(ways).toContainText('The treasury has not set aside any USDG for this yet');
  const text = 'It buys weather data and sells forecasts to farms.';
  await ways.getByLabel(/What the agent does/).fill(text);
  await ways.getByRole('button', { name: 'Ask for a starter line' }).click();
  await expect(ways).toContainText('Your request waits for an answer');
  await page.reload();
  await expect(ways).toContainText('Your request waits for an answer');
  await ways.getByRole('tab', { name: 'Seat' }).click();
  await expect(ways).toContainText('3 counted loans. This agent has 0.');
  await expect(ways.getByRole('button', { name: 'Open a seat' })).toBeDisabled();
  await ways.getByRole('tab', { name: 'Collateral' }).click();
  await expect(ways).toContainText('No token is accepted as collateral yet.');
});

test('opens a seat after three loans', async ({ page, wallet, chain }) => {
  const { me, line, does } = await setup(chain, wallet);
  await line();
  const { feed, setPrice } = await chain.furnish();
  for (let i = 0; i < 3; i += 1) {
    await does(me, 'CluznPool', 'draw', 1n, usd(5));
    await chain.wait(DAY + 60);
    await does(me, 'CluznPool', 'repay', 1n, usd(5.1));
  }
  await setPrice(2);
  const { CluznToken } = chain.addresses;
  await chain.asAdmin('CluznPriceBook', 'setFeed', CluznToken, feed, 2 * DAY, 1n, 10n ** 12n);
  await chain.giveClzn(me, 1_000_000);

  await enter(page, '/app/borrow?way=seat', wallet);
  const ways = page.locator('#ways');
  await expect(ways).toContainText('Worth now2,000,000.00 USDG, at 2.00 USD, just now');
  await ways.getByRole('button', { name: 'Open a seat' }).click();
  await expect(page.getByRole('dialog')).toContainText('1,000,000.00 CLZN');
  await confirm(page, 'Open a seat', 'Opened a seat for Atlas');
  await expect(card(page, 2)).toContainText('from you (Seat)');
  await expect(ways.getByRole('button', { name: 'Open a seat' })).toBeDisabled();
});

test('locks a token as collateral', async ({ page, wallet, chain }) => {
  const { me, line } = await setup(chain, wallet);
  await line();
  await (await chain.furnish()).giveStock(me);
  await enter(page, '/app/borrow?way=collateral', wallet);
  const ways = page.locator('#ways');
  await expect(ways).toContainText('200.00 USD');
  await ways.getByLabel('Amount to lock', { exact: true }).fill('0.1');
  await expect(ways).toContainText('Largest line 9.80');
  await ways.getByLabel('Line', { exact: true }).fill('9');
  await ways.getByRole('button', { name: 'Lock and open' }).click();
  await confirm(page, 'Lock collateral', 'Locked 0.10 tSTOCK');
  await expect(card(page, 2)).toContainText('0.1000 tSTOCK from you (Collateral)');
});

test('stakes, claims and unstakes', async ({ page, wallet, chain }) => {
  await chain.giveClzn(wallet.address, 300);
  await enter(page, '/app/stake', wallet);
  await expect(page.locator('main')).toContainText('Nothing right now');
  await page.getByLabel('Amount', { exact: true }).fill('300');
  await page.locator('#main').getByRole('button', { name: 'Stake CLZN' }).click();
  await confirm(page, 'Stake CLZN', 'Staked 300.00 CLZN');

  await chain.giveUsdg(chain.addresses.CluznRouter, 70);
  await chain.asAdmin('CluznRouter', 'distribute');
  await chain.wait(DAY);
  await expect(page.locator('main')).toContainText('5.00 USDG per day');
  await page.locator('#main').getByRole('button', { name: 'Claim USDG' }).click();
  await confirm(page, 'Claim USDG', 'Claimed your USDG');
  expect(await chain.balance(chain.addresses.usdg, wallet.address)).toBeGreaterThan(usd(4.9));

  await page.getByText('Unstake', { exact: true }).click();
  await page.getByRole('button', { name: /^Use the most/ }).click();
  await page.locator('#main').getByRole('button', { name: 'Unstake CLZN' }).click();
  await confirm(page, 'Unstake CLZN', 'Unstaked 300.00 CLZN');
  expect(await chain.balance(chain.addresses.CluznToken, wallet.address)).toBe(parseEther('300'));
});

test('stops what is new while paused, and keeps every way out open', async ({
  page,
  wallet,
  chain,
}) => {
  const { me, line, does } = await setup(chain, wallet);
  await line();
  await does(me, 'CluznPool', 'deposit', usd(10), me);
  await does(me, 'CluznPool', 'draw', 1n, usd(10));
  await chain.giveClzn(me, 10);
  const { CluznToken, CluznStaking } = chain.addresses;
  await chain.send(me, 'CluznToken', CluznToken, 'approve', [CluznStaking, MOST]);
  await does(me, 'CluznStaking', 'stake', parseEther('10'));
  await chain.pauseAll();

  await enter(page, '/app/lend', wallet);
  await expect(page.locator('main')).toContainText('New deposits are paused right now');
  await expect(page.getByLabel('Amount', { exact: true })).toBeDisabled();
  await page.getByText('Withdraw', { exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('10');
  await page.locator('#main').getByRole('button', { name: 'Withdraw USDG' }).click();
  await confirm(page, 'Withdraw USDG', 'Withdrew 10.00 USDG');

  await page.goto('/app/stake');
  await expect(page.locator('main')).toContainText('New stakes are paused right now');
  await page.getByText('Unstake', { exact: true }).click();
  await page.getByRole('button', { name: /^Use the most/ }).click();
  await page.locator('#main').getByRole('button', { name: 'Unstake CLZN' }).click();
  await confirm(page, 'Unstake CLZN', 'Unstaked 10.00 CLZN');

  await page.goto('/app/borrow');
  await expect(page.locator('#ways')).toContainText('New lines are paused right now.');
  await card(page, 1).getByRole('button', { name: 'Repay USDG' }).click();
  await confirm(page, 'Repay USDG', 'Repaid 10.20 USDG');
  await expect(card(page, 1).getByRole('button', { name: 'Draw USDG' })).toBeDisabled();
  await expect(card(page, 1)).toContainText('Drawing is paused right now.');
  await wallet.setAccount(1);
  await expect(page.locator('#register')).toContainText('New agents are paused right now');
  await card(page, 1).getByRole('button', { name: 'Close the line' }).click();
  await confirm(page, 'Close the line', 'Closed line 1');
});

test('a refusal in the wallet sends nothing, and can be tried again', async ({
  page,
  wallet,
  chain,
}) => {
  await setup(chain, wallet);
  await enter(page, '/app/borrow', wallet);
  await page.getByLabel('Agent name').fill('Atlas');
  await page.locator('#main').getByRole('button', { name: 'Register agent' }).click();
  wallet.refuses.add('eth_sendTransaction');
  const box = page.getByRole('dialog');
  await box.getByRole('button', { name: 'Register agent' }).click();
  await expect(box).toContainText('You cancelled it. Nothing was sent.');
  wallet.refuses.clear();
  await box.getByRole('button', { name: 'Try again' }).click();
  await confirm(page, 'Register agent', 'Registered Atlas');
});

test('says so when the network does not answer, and comes back by itself', async ({
  page,
  wallet,
  outage,
}) => {
  outage.chain = true;
  await page.goto('/app/lend');
  expect(wallet.asked).not.toContain('eth_sendTransaction');
  await expect(page.locator('main')).toContainText('The network does not answer');
  outage.chain = false;
  await expect(page.locator('main')).toContainText('1.000000 USDG', { timeout: 30_000 });
  await expect(page.locator('main')).not.toContainText('The network does not answer');
});

test('shows a new visitor three doors, and unknown numbers honestly', async ({ page, wallet }) => {
  await page.goto('/app');
  await expect(page.locator('.doors a')).toHaveCount(3);
  await connect(page);
  await expect(page.locator('main')).toContainText('0.00 USDG');
  await expect(page.locator('.doors a')).toHaveCount(3);
  await page.goto('/app/borrow?line=99');
  await expect(page.locator('#visit')).toContainText('There is no line with this number');
  await page.goto('/app/borrow?sponsor=99');
  await expect(page.locator('#visit')).toContainText('There is no agent with this number');
  expect(wallet.asked).not.toContain('eth_sendTransaction');
});
