// The GPU desk and the console, clicked through by a buyer and an operator in the same browser.
import { generateKeyPairSync } from 'node:crypto';
import { createPublicClient, custom, numberToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { robinhood } from 'viem/chains';
import { ROLES } from '../../scripts/contracts/roles.js';
import { createChainReader } from '../../server/chain.js';
import { createDb } from '../../server/db.js';
import { createFieldCrypto } from '../../server/field-crypto.js';
import { createComputeService } from '../../worker/compute/service.js';
import { usd } from '../chain/local.js';
import { connect, expect, test, walletButton } from './wallet.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../chain/local.js').LocalChain} LocalChain */
/** @typedef {import('./wallet.js').TestWallet} TestWallet */

const PURPOSE = 'Atlas buys weather data and sells forecasts to farmers.';

/** A key as ssh-keygen writes it. */
function newKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const part = (/** @type {Buffer} */ data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, data]);
  };
  const blob = Buffer.concat([part(Buffer.from('ssh-ed25519')), part(raw)]).toString('base64');
  return {
    publicKey: `ssh-ed25519 ${blob}`,
    privateKey: String(privateKey.export({ format: 'pem', type: 'pkcs8' })),
  };
}

/** The second account of the wallet is the one that may open the console, with every role of it.
 * @param {LocalChain} chain @param {TestWallet} wallet */
async function setup(chain, wallet) {
  const operator = privateKeyToAccount(
    /** @type {`0x${string}`} */ (process.env.TEST_OPERATOR_KEY),
  );
  wallet.accounts[1] = operator;
  await chain.actAs(operator.address);
  /** @type {[string, `0x${string}`][]} */
  const roles = [
    ['CluznStarter', ROLES.SPONSOR_ROLE],
    ['CluznCompute', ROLES.PRICE_ROLE],
    ['CluznCompute', ROLES.OPERATOR_ROLE],
    ['CluznCompute', `0x${'0'.repeat(64)}`],
    ['CluznGuard', ROLES.GUARDIAN_ROLE],
  ];
  for (const [name, role] of roles) {
    await chain.asAdmin(/** @type {any} */ (name), 'grantRole', role, operator.address);
  }
  await chain.giveUsdg(wallet.accounts[0].address, 1_000);
}
/** Confirms the open window and waits for its result. @param {Page} page @param {string} action @param {string} result */
async function confirm(page, action, result) {
  const box = page.getByRole('dialog', { name: action });
  await box.getByRole('button', { name: action, exact: true }).click();
  const done = page.getByRole('dialog', { name: result });
  await expect(done).toBeVisible();
  await done.getByRole('button', { name: 'Done' }).click();
  await expect(done).toBeHidden();
}
/** @param {Page} page @param {TestWallet} wallet @param {number} index */
async function become(page, wallet, index) {
  await wallet.setAccount(index);
  await expect(await walletButton(page)).toContainText(wallet.short);
}
/** @param {Page} page */
async function openConsole(page) {
  await page.goto('/operator');
  const signIn = page.locator('#main').getByRole('button', { name: 'Sign in' });
  await signIn.click();
  await expect(page.getByRole('heading', { name: 'Starter requests' })).toBeVisible();
}

/** Asks for a starter line, as the page of the owner does. @param {Page} page @param {string} agentId */
async function ask(page, agentId) {
  const status = await page.evaluate(
    (body) =>
      fetch('/api/starter-requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).then((response) => response.status),
    { agentId, purpose: `${PURPOSE} Number ${agentId}.` },
  );
  expect(status).toBeLessThan(300);
}

test('a machine from the order to the refund, started by hand', async ({ page, wallet, chain }) => {
  test.setTimeout(120_000);
  await setup(chain, wallet);
  await chain.asAdmin('CluznCompute', 'addGpu', 'RTX 4090', 500_000n);
  const { TEST_DATABASE_URL = '', TEST_FIELD_KEY = '' } = process.env;
  const client = /** @type {any} */ (
    createPublicClient({ chain: robinhood, transport: custom(chain.provider), cacheTime: 0 })
  );
  const worker = createComputeService({
    db: createDb(TEST_DATABASE_URL),
    reader: createChainReader({ chain: robinhood, urls: [], client }),
    crypto: createFieldCrypto(TEST_FIELD_KEY),
    provider: null,
    signer: null,
    probe: async () => true,
  });

  // Buying.
  await page.goto('/compute');
  await expect(
    page.getByText('Machines are started by hand and can take a few hours.'),
  ).toBeVisible();
  await expect(page.getByRole('row', { name: /RTX 4090.*24 GB.*0\.50 USDG/ })).toBeVisible();
  await connect(page);
  await page.getByLabel('Hours', { exact: true }).fill('2');
  await expect(page.locator('#main').getByText('1.01 USDG')).toBeVisible();
  await page.locator('#main').getByRole('button', { name: 'Buy GPU time' }).click();
  await confirm(page, 'Buy GPU time', 'Bought 2 hours of RTX 4090');
  const order = page.getByRole('article', { name: 'Order 1' });
  await expect(order).toContainText('0.98 USDG');

  // A private key is refused, and gone from the page.
  const keys = newKeys();
  await order.getByRole('button', { name: 'Start a machine' }).click();
  const start = page.getByRole('dialog', { name: 'Start a machine' });
  const key = start.getByLabel('Your public SSH key');
  await key.fill(keys.privateKey);
  await expect(start.getByText(/private key/i)).toBeVisible();
  await expect(key).toHaveValue('');
  await key.fill(keys.publicKey);
  await confirm(page, 'Start a machine', 'Asked for the machine');
  const machine = page.getByRole('article', { name: 'Machine 1' });
  await expect(machine).toContainText('Waiting');
  await expect(order.getByRole('button', { name: 'Refund the order' })).toBeDisabled();
  await worker.tick();

  // The operator starts it.
  await become(page, wallet, 1);
  await openConsole(page);
  const job = page.getByRole('article', { name: 'Job 1' });
  await expect(job).toContainText(keys.publicKey);
  await job.getByRole('button', { name: 'Enter the connection' }).click();
  const connection = page.getByRole('dialog', { name: 'Connection of job 1' });
  const save = connection.getByRole('button', { name: 'Save the connection' });
  await connection.getByLabel('Address').fill('192.168.1.4');
  await connection.getByLabel('Port').fill('22022');
  await expect(save).toBeDisabled();
  await connection.getByLabel('Address').fill('gpu.example.com');
  await save.click();
  await expect(connection).toBeHidden();
  await worker.tick();
  await page.reload();
  await job.getByRole('button', { name: 'Start the job' }).click();
  await confirm(page, 'Start the job', 'Started job 1');
  await worker.tick();

  // The buyer uses it and stops it.
  await become(page, wallet, 0);
  await page.goto('/compute');
  await expect(machine).toContainText('Running');
  await expect(machine).not.toContainText('gpu.example.com');
  await machine.getByRole('button', { name: 'Sign in to see the connection' }).click();
  await expect(machine).toContainText('ssh -p 22022 root@gpu.example.com');
  await machine.getByRole('button', { name: 'Stop the machine' }).click();
  await expect(machine).toContainText('You stopped it');
  await worker.tick();

  // The operator settles it.
  await become(page, wallet, 1);
  await openConsole(page);
  await job.getByRole('button', { name: 'The machine is stopped' }).click();
  await expect(job).toContainText('The worker stops the machine.');
  await worker.tick();
  // This chain has no block, and so no time, while nobody sends anything.
  await chain.wait(120);
  await page.reload();
  await job.getByRole('button', { name: 'Settle the job' }).click();
  await confirm(page, 'Settle the job', 'Settled job 1');
  await worker.tick();
  await page.reload();
  await expect(page.getByRole('row', { name: /1, RTX 4090.*Settled/ })).toBeVisible();

  // What is left goes back.
  await become(page, wallet, 0);
  await page.goto('/compute');
  await order.getByRole('button', { name: 'Refund the order' }).click();
  await confirm(page, 'Refund the order', /** @type {any} */ (/^Refunded 0\.9/));
  await expect(order).toBeHidden();
  await expect(page.getByText('Closed orders (1)')).toBeVisible();
});

test('the console decides requests, sets prices, moves fees and pauses', async ({
  page,
  wallet,
  chain,
}) => {
  test.setTimeout(90_000);
  await setup(chain, wallet);
  const { addresses } = chain;
  // Other tests ask for agent 1 in the same database.
  for (let i = 1; i <= 42; i += 1) {
    const owner = i > 40 ? wallet.accounts[i - 41].address : numberToHex(4096 + i, { size: 20 });
    await chain.actAs(owner);
    await chain.send(owner, 'CluznRegistry', addresses.CluznRegistry, 'register', [
      `Atlas ${i}`,
      '',
    ]);
  }
  await page.goto('/app');
  await connect(page);
  const answers = await page.evaluate(() => fetch('/api/operator').then((r) => r.status));
  expect(answers).toBe(401);

  // The buyer is signed in, but no operator.
  await page.goto('/operator');
  await page.locator('#main').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('This wallet does not run Cluzn')).toBeVisible();
  await expect(page.locator('#requests')).toBeHidden();
  await ask(page, '41');

  await become(page, wallet, 1);
  await openConsole(page);
  await ask(page, '42');
  await page.reload();
  const [first, second] = ['41', '42'].map((id) =>
    page.getByRole('article', { name: `Request of agent ${id}` }),
  );
  await expect(first).toContainText(`${PURPOSE} Number 41.`);
  await expect(first).toContainText('has no free coverage');
  await expect(first.getByRole('button', { name: 'Grant the line' })).toBeDisabled();
  await expect(page.locator('#coverage')).toContainText('Empty, no line can open');

  // Coverage arrives from the treasury.
  await chain.furnish();
  await page.reload();
  await first.getByRole('button', { name: 'Grant the line' }).click();
  await page.getByRole('dialog').getByLabel('Limit', { exact: true }).fill('4');
  await confirm(page, 'Grant the starter line', 'Granted 4.00 USDG to Atlas 41');
  await expect(first).toBeHidden();
  await second.getByRole('button', { name: 'Decline' }).click();
  const decline = page.getByRole('dialog', { name: 'Decline the request' });
  await expect(decline.getByRole('button', { name: 'Decline the request' })).toBeDisabled();
  await decline.getByLabel('Reason').fill('Please register the agent with a description first.');
  await decline.getByRole('button', { name: 'Decline the request' }).click();
  await expect(second).toBeHidden();

  // A first model, then a price step that is too large.
  await page.getByRole('button', { name: 'Add a GPU' }).click();
  await page.getByRole('dialog').getByLabel('Price of an hour', { exact: true }).fill('0.5');
  await confirm(page, 'Add a GPU', /** @type {any} */ (/^Added /));
  await page.locator('#prices').getByRole('button', { name: 'Set the price' }).click();
  const price = page.getByRole('dialog', { name: 'Set the price' });
  await price.getByLabel('Price of an hour', { exact: true }).fill('0.7');
  await expect(price).toContainText('from 0.375000 USDG to 0.625000 USDG');
  await price.getByLabel('Price of an hour', { exact: true }).fill('0.6');
  await confirm(page, 'Set the price', /** @type {any} */ (/^Set the price of /));
  await expect(page.locator('#prices')).toContainText('0.6000 USDG');

  // Fees that wait.
  await chain.giveUsdg(addresses.CluznRouter, 40);
  await page.reload();
  await page.locator('#fees').getByRole('button', { name: 'Pay out' }).click();
  await confirm(page, 'Pay out the fees', 'Paid out the fees');
  expect(await chain.balance(addresses.usdg, addresses.CluznRouter)).toBeLessThan(usd(1));

  await page.locator('#pause').getByRole('button', { name: 'Pause everything' }).click();
  const pause = page.getByRole('dialog', { name: 'Pause everything' });
  const go = pause.getByRole('button', { name: 'Pause everything' });
  await expect(go).toBeDisabled();
  await pause.getByLabel('Type PAUSE to confirm').fill('pause');
  await expect(go).toBeDisabled();
  await pause.getByLabel('Type PAUSE to confirm').fill('PAUSE');
  await confirm(page, 'Pause everything', 'Paused everything');

  // Whoever asked reads the answer.
  await become(page, wallet, 0);
  await page.goto('/compute');
  await expect(page.getByText('Buying is paused right now')).toBeVisible();
});

test('an empty desk says so, and an old price cannot be bought @phone', async ({
  page,
  wallet,
  chain,
}) => {
  await page.goto('/compute');
  await expect(page.getByText('GPU time is not on sale yet')).toBeVisible();
  await expect(page.getByText('No prices published')).toBeVisible();
  await chain.asAdmin('CluznCompute', 'addGpu', 'RTX 4090', 500_000n);
  await chain.wait(90_000);
  await page.reload();
  await expect(page.getByText('This price is too old to buy at')).toBeVisible();
  await connect(page);
  await expect(await walletButton(page)).toContainText(wallet.short);
  await page.keyboard.press('Escape');
  await page.getByLabel('Hours', { exact: true }).fill('1');
  await expect(page.locator('#main').getByRole('button', { name: 'Buy GPU time' })).toBeDisabled();
});
