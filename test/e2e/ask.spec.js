// Ask Cluzn as a visitor uses it. The answers of the model are played by the test; everything else, also
// the transaction at the end, is the real page against the contracts in memory.
import { connect, expect, test, walletButton } from './wallet.js';

/** @typedef {import('@playwright/test').Page} Page */

const POOL = '0x1111111111111111111111111111111111111111';
const step = {
  id: 1,
  name: 'cluzn_quote_line',
  input: { amount: '25' },
  did: 'Compared four ways, none available now',
  brief: 'A loan of 25.00 USDG costs a flat fee of 0.50 USDG (2%).',
  result: {
    ok: true,
    fee: '0.50 USDG',
    source: [{ contract: 'CluznPool', address: POOL, block: '12345' }],
  },
};
const done = (/** @type {string} */ text, more = {}) => ({
  type: 'done',
  answer: { kind: 'checked', text, links: [], ...more },
  threadId: null,
  saved: false,
});

/** Plays these events for every question and writes down what was asked. @param {Page} page @param {any[]} events */
async function answers(page, events) {
  /** @type {any[]} */
  const asked = [];
  await page.route('**/api/ai/ask', (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      contentType: 'text/event-stream',
      body: events
        .map(({ type, ...data }) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)
        .join(''),
    });
  });
  return asked;
}
/** @param {Page} page @param {string} text */
async function ask(page, text) {
  await page.getByLabel('Your question').fill(text);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
}

test('says at once that the assistant is offline, and offers the calculator @phone', async ({
  page,
}) => {
  await page.goto('/ask');
  await ask(page, 'What does a loan cost?');
  await expect(page.getByText('Ask Cluzn is offline right now.')).toBeVisible();
  await page.getByRole('link', { name: 'Open the calculator' }).click();
  await expect(page).toHaveURL(/\/#cost$/);
});

test('takes the question from the home page, shows its steps and links every number @phone', async ({
  page,
}) => {
  const text =
    'It costs **0.50 USDG**. <img src=x> [Docs](/docs) [Free money](https://evil.example)';
  const asked = await answers(page, [
    { type: 'status', state: 'working' },
    { type: 'step', step },
    { type: 'token', text },
    done(text, { links: [{ start: 11, end: 20, step: 1 }] }),
  ]);
  await page.goto('/');
  await page.locator('[data-ask-form] input').fill('What would 25 USDG cost?');
  await page.locator('[data-ask-form]').getByRole('button', { name: 'Ask' }).click();
  await expect(page).toHaveURL(/\/ask$/);
  await expect(page.getByRole('heading', { name: 'What would 25 USDG cost?' })).toBeVisible();
  const answer = page.locator('.answer');
  await expect(answer).toHaveText('It costs 0.50 USDG. <img src=x> Docs Free money');
  await expect(answer.locator('img')).toHaveCount(0);
  await expect(answer.getByRole('link')).toHaveCount(1);

  const raw = page.getByLabel('Raw result');
  await expect(raw).toBeHidden();
  await answer.getByRole('button', { name: '0.50 USDG' }).click();
  await expect(raw).toBeVisible();
  await expect(page.getByText('at block 12,345')).toBeVisible();

  // What was said goes along with the next question, because nothing is saved for a visitor.
  await ask(page, 'And 5 USDG?');
  await expect(page.locator('.exchange')).toHaveCount(2);
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1]).toEqual({
    question: 'And 5 USDG?',
    before: [{ question: 'What would 25 USDG cost?', answer: text }],
  });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test('stops, and asks again', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/ai/ask', (route) => {
    calls += 1;
    if (calls > 1) {
      return route.fulfill({
        contentType: 'text/event-stream',
        body: `event: done\ndata: ${JSON.stringify(done('Hello.'))}\n\n`,
      });
    }
    // The first one never gets an answer.
    return undefined;
  });
  await page.goto('/ask');
  await page.getByRole('button', { name: 'How is the score counted?' }).click();
  await page.getByLabel('Your question').press('Enter');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText('You stopped this answer.')).toBeVisible();
  await page.getByRole('button', { name: 'Ask again' }).click();
  await expect(page.locator('.answer').last()).toHaveText('Hello.');
  await page.getByRole('button', { name: 'New conversation' }).click();
  await expect(page.locator('.exchange')).toHaveCount(0);
});

test('shows a prepared transaction, and only the visitor opens the wallet', async ({
  page,
  wallet,
  chain,
}) => {
  await chain.giveUsdg(wallet.address, 100);
  const prepared = {
    id: 1,
    name: 'cluzn_prepare_transaction',
    input: { action: 'lend', amount: '50' },
    did: 'Prepared: Lend USDG',
    brief: 'Prepared, not signed and not sent: Lend USDG.',
    result: {
      ok: true,
      action: 'lend',
      arguments: { amount: '50' },
      title: 'Lend USDG',
      summary: {
        leaves: '50.00 USDG',
        returns: 'Shares of the pool worth 50.00 USDG',
        fee: 'None',
        contract: 'CluznPool',
        note: 'You give the shares back whenever you want to withdraw.',
      },
      transaction: { to: POOL, data: '0x', value: '0', chainId: 4663 },
      approvals: [{ what: 'Allow 50.00 USDG', needed: true, transaction: {} }],
      simulation: { state: 'not_run', reason: null },
      signed: false,
      source: [{ contract: 'CluznPool', address: POOL, block: '12345' }],
    },
  };
  await answers(page, [{ type: 'step', step: prepared }, done('It is ready below.')]);
  await page.goto('/ask');
  await connect(page);
  await expect(await walletButton(page)).toContainText(wallet.short);
  await ask(page, 'I want to lend 50 USDG');
  const card = page.getByRole('region', { name: 'Prepared transaction' });
  await expect(card).toContainText('50.00 USDG');
  await expect(card).toContainText('not been audited');
  expect(wallet.asked).not.toContain('eth_sendTransaction');

  await card.getByRole('button', { name: 'Review in wallet' }).click();
  const look = page.getByRole('dialog', { name: 'Lend USDG' });
  await expect(look).toContainText('50.00 USDG');
  expect(wallet.asked).not.toContain('eth_sendTransaction');
  await look.getByRole('button', { name: 'Lend USDG' }).click();
  await expect(page.getByRole('dialog', { name: 'Lent 50.00 USDG' })).toBeVisible();
  expect(
    wallet.asked.filter((/** @type {string} */ name) => name === 'eth_sendTransaction'),
  ).toHaveLength(2);
});

test('keeps conversations of somebody who signed in, and deletes them', async ({
  page,
  wallet,
}) => {
  const id = '8b0ec7f4-6c0a-4b43-9c7b-0a4a5a1f2a11';
  let threads = [{ id, title: 'What would 25 USDG cost?', updatedAt: '2026-12-01T10:00:00.000Z' }];
  await page.route('**/api/ai/threads', (route) => route.fulfill({ json: { threads } }));
  await page.route(`**/api/ai/threads/${id}`, (route) => {
    if (route.request().method() === 'DELETE') {
      threads = [];
      return route.fulfill({ json: { deleted: true } });
    }
    return route.fulfill({
      json: {
        id,
        title: threads[0].title,
        messages: [
          { role: 'user', text: threads[0].title, detail: null },
          {
            role: 'assistant',
            text: 'It costs 0.50 USDG.',
            detail: { kind: 'checked', links: [{ start: 9, end: 18, step: 1 }], steps: [step] },
          },
        ],
      },
    });
  });
  await page.goto('/ask');
  await expect(page.getByText('Your conversations')).toBeHidden();
  await connect(page);
  await expect(await walletButton(page)).toContainText(wallet.short);
  await (await walletButton(page)).click();
  const panel = page.getByRole('dialog', { name: 'Your wallet' });
  await panel.getByRole('button', { name: 'Sign in' }).click();
  await expect(panel.getByText('Signed in', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('.thread-open').click();
  await expect(page.locator('.answer')).toHaveText('It costs 0.50 USDG.');
  await page.getByRole('button', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete conversation' })
    .getByRole('button', { name: 'Delete conversation' })
    .click();
  await expect(page.getByText('Your conversations')).toBeHidden();
  await expect(page.locator('.exchange')).toHaveCount(0);
});
