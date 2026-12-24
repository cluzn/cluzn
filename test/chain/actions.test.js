// Every action of the app, sent by the same code as in the browser, against the real contracts on a chain
// in memory. test/chain/local.js explains why this cannot reach the real one.
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { createPublicClient, custom, getAddress, parseEther } from 'viem';
import { robinhood } from 'viem/chains';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkContracts } from '../../scripts/contracts/checks.js';
import { ROLES } from '../../scripts/contracts/roles.js';
import { createChainReader } from '../../server/chain.js';
import { startLocalChain, usd } from './local.js';

const DAY = 86_400;
const NAMES = /** @type {const} */ (['lender', 'owner', 'agent', 'sponsor', 'stranger']);

/** @type {import('./local.js').LocalChain} */
let chain;
/** @type {Record<typeof NAMES[number], `0x${string}`>} */
let who;
/** @type {typeof import('../../src/chain/reads.js')} */
let reads;
/** @type {typeof import('../../src/chain/writes.js')} */
let writes;
/** @type {typeof import('../../src/wallet/tx.js')} */
let tx;
/** @type {import('viem').PublicClient} */
let client;
/** @type {string} */
let clean;

beforeAll(async () => {
  // The app reads its addresses from the settings of mainnet. The chain behind them is ours.
  vi.stubEnv('VITE_CHAIN', 'mainnet');
  vi.resetModules();
  chain = await startLocalChain();
  reads = await import('../../src/chain/reads.js');
  writes = await import('../../src/chain/writes.js');
  tx = await import('../../src/wallet/tx.js');
  const { BATCH } = await import('../../src/chain/client.js');
  client = /** @type {any} */ (
    createPublicClient({
      chain: robinhood,
      transport: custom(chain.provider, { retryCount: 0 }),
      batch: BATCH,
      pollingInterval: 20,
      cacheTime: 0,
    })
  );
  who = /** @type {any} */ ({});
  for (const [i, name] of NAMES.entries()) {
    who[name] = await chain.actAs(/** @type {any} */ (`0x${String(i + 1).repeat(40)}`));
    await chain.giveUsdg(who[name], 2_000);
  }
}, 60_000);
beforeEach(async () => {
  clean = await chain.snapshot();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => chain.restore(clean));

const now = async () => Number((await client.getBlock()).timestamp);

/** Runs steps as this account, and says how it ended. @param {`0x${string}`} account @param {import('../../src/wallet/tx.js').Step[]} steps */
async function run(account, steps) {
  const values = new Map();
  const storage = {
    getItem: (/** @type {string} */ key) => values.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => values.set(key, value),
    removeItem: (/** @type {string} */ key) => values.delete(key),
  };
  const { runSteps } = tx.createTransactions({
    wallet: /** @type {any} */ ({
      get: () => ({ status: 'connected', address: account }),
      client: async () => ({
        reader: () => client,
        write: (/** @type {any} */ request) => chain.wallet.writeContract(request),
      }),
    }),
    chainId: robinhood.id,
    storage,
    onConfirmed: () => {},
  });
  return runSteps(steps);
}
/** @param {`0x${string}`} account @param {import('../../src/wallet/tx.js').Step[]} steps */
async function does(account, steps) {
  expect(await run(account, steps)).toMatchObject({ status: 'confirmed' });
}

/** An agent with a line of 20 USDG from its sponsor, and a pool to draw from. */
async function agentWithLine() {
  await does(who.lender, writes.lend(usd(500)));
  await does(who.owner, writes.register('Atlas', ''));
  await does(who.sponsor, writes.invite(1n, usd(20), usd(20.4)));
  return 1n;
}
const line = async (/** @type {bigint} */ id) => {
  const found = await reads.readLine(client, id, await now());
  if (!found) throw new Error('No such line');
  return found;
};

describe('the local chain', { timeout: 30_000 }, () => {
  it('is what stands on the real one', async () => {
    // On the real chain the events of the constructors say who the admin is. Here they are at the
    // address the contract was made at, so the admin is given its role once more.
    const { admin, scoreAdmin, treasury, addresses } = chain;
    const role = ROLES.DEFAULT_ADMIN_ROLE;
    for (const name of Object.keys(addresses)) {
      if (['usdg', 'CluznToken', 'CluznLens', 'CluznTimelock'].includes(name)) continue;
      const holder = name === 'CluznScore' ? scoreAdmin : admin;
      await chain.asAdmin(name, 'grantRole', role, treasury);
      await chain.send(treasury, name, addresses[name], 'revokeRole', [role, holder]);
      await chain.send(treasury, name, addresses[name], 'grantRole', [role, holder]);
      await chain.asAdmin(name, 'revokeRole', role, treasury);
    }
    const { findings } = await checkContracts(client, { addresses, expected: chain });
    expect(findings.filter(({ state }) => state === 'fail')).toEqual([]);
    expect(findings.filter(({ state }) => state === 'todo')).toHaveLength(7);
  });
});

describe('lending', { timeout: 30_000 }, () => {
  it('lends, reads the share, and takes everything out again', async () => {
    const before = await reads.readAccount(client, who.lender);
    await does(who.lender, writes.lend(usd(250.5)));
    const [pool, account] = await Promise.all([
      reads.readPool(client),
      reads.readAccount(client, who.lender),
    ]);
    expect(pool).toMatchObject({ totalAssets: usd(250.5), room: usd(749.5), paused: false });
    expect(account).toMatchObject({ lent: usd(250.5), withdrawable: usd(250.5) });

    await does(who.lender, writes.withdraw(usd(50)));
    expect(await reads.readPut(client, who.lender)).toBe(usd(200.5));
    await does(who.lender, writes.withdraw(usd(200.5), { everything: true }));
    const after = await reads.readAccount(client, who.lender);
    expect(after).toMatchObject({ shares: 0n, lent: 0n, usdg: before.usdg });
    expect(await reads.readPut(client, who.lender)).toBe(0n);
  });

  it('refuses more than the pool takes, in one plain sentence', async () => {
    expect(await run(who.lender, writes.lend(usd(1_001)))).toEqual({
      status: 'failed',
      message: 'The pool does not take that much right now. Try a smaller amount.',
    });
  });

  it('only gives back what is not lent out', async () => {
    const id = await agentWithLine();
    await does(who.owner, writes.draw(id, usd(20)));
    const account = await reads.readAccount(client, who.lender);
    expect(account).toMatchObject({ lent: usd(500), withdrawable: usd(480) });
    // The page may still think that everything can go. Then the exact amount decides.
    const { message } = await run(who.lender, writes.withdraw(usd(500), { everything: true }));
    expect(message).toMatch(/Part of the pool is lent out/);
    await does(who.lender, writes.withdraw(usd(480)));
  });
});

describe('agents', { timeout: 30_000 }, () => {
  it('registers, and finds the agent of its owner', async () => {
    await does(who.owner, writes.register('Atlas', 'ipfs://a'));
    const [{ agent, lineIds }] = await reads.readAgents(client, who.owner);
    expect(agent).toMatchObject({
      id: 1n,
      name: 'Atlas',
      uri: 'ipfs://a',
      active: true,
      repaid: 0,
    });
    expect(lineIds).toEqual([]);
    expect(await reads.readAgents(client, who.stranger)).toEqual([]);
    expect(await reads.readAgent(client, 9n)).toBeNull();
    expect((await run(who.owner, writes.register('Second', ''))).message).toBe(
      'This wallet already belongs to an agent.',
    );
  });

  it('moves signing to a second wallet, and the owner still finds the agent', async () => {
    await does(who.owner, writes.register('Atlas', ''));
    await does(who.owner, writes.proposeWallet(1n, who.agent));
    const [{ agent: waiting }] = await reads.readAgents(client, who.agent);
    expect(waiting).toMatchObject({ wallet: who.owner, pendingWallet: who.agent });
    expect((await run(who.stranger, writes.acceptWallet(1n))).message).toMatch(/not proposed/);

    await does(who.agent, writes.acceptWallet(1n));
    for (const account of [who.owner, who.agent]) {
      const [{ agent }] = await reads.readAgents(client, account);
      expect(agent).toMatchObject({ owner: who.owner, wallet: who.agent, pendingWallet: null });
    }
  });
});

describe('the API', { timeout: 30_000 }, () => {
  it('knows who controls an agent', async () => {
    await does(who.owner, writes.register('Atlas', ''));
    await does(who.owner, writes.proposeWallet(1n, who.agent));
    await does(who.agent, writes.acceptWallet(1n));
    // The API asks over HTTP, so for this one test the chain gets an address on this computer.
    const server = createServer(async (request, response) => {
      const { id, method, params } = JSON.parse(await text(request));
      const result = await chain.provider.request({ method, params });
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ jsonrpc: '2.0', id, result }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)));
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    try {
      const reader = createChainReader({ chain: robinhood, urls: [`http://127.0.0.1:${port}`] });
      expect(await reader.controls(who.owner, 1n)).toBe(true);
      expect(await reader.controls(who.agent, 1n)).toBe(true);
      expect(await reader.controls(who.stranger, 1n)).toBe(false);
      expect(await reader.controls(who.owner, 2n)).toBe(false);
    } finally {
      server.close();
    }
  });
});

describe('a line from a sponsor', { timeout: 30_000 }, () => {
  it('locks the bond, is drawn, repaid in two parts, and gives the bond back', async () => {
    const start = await chain.balance(chain.addresses.usdg, who.sponsor);
    const id = await agentWithLine();
    expect(await line(id)).toMatchObject({
      way: 'invite',
      state: 'open',
      limit: usd(20),
      debt: 0n,
      backing: { holder: who.sponsor, amount: usd(20.4), symbol: 'USDG' },
    });
    expect(await reads.readBackedIds(client, who.sponsor)).toEqual([id]);

    const refused = await run(who.stranger, writes.draw(id, usd(10)));
    expect(refused.message).toBe('Only the wallet of the agent can draw this line.');
    await does(who.owner, writes.draw(id, usd(10)));
    expect(await line(id)).toMatchObject({ state: 'drawn', debt: usd(10.2), fee: usd(0.2) });

    await chain.wait(2 * DAY);
    // Anybody can pay.
    await does(who.stranger, writes.repay(id, usd(4)));
    expect(await line(id)).toMatchObject({ state: 'drawn', debt: usd(6.2), fee: 0n });
    expect((await run(who.sponsor, writes.closeLine('invite', id))).status).toBe('failed');
    await does(who.owner, writes.repay(id, usd(6.2)));
    expect(await line(id)).toMatchObject({ state: 'open', debt: 0n });
    const again = await run(who.owner, writes.repay(id, usd(1)));
    expect(again.message).toBe('This line has no debt any more. Nothing was sent.');

    const [{ agent }] = await reads.readAgents(client, who.owner);
    expect(agent).toMatchObject({ repaid: 1, defaults: 0 });
    await does(who.sponsor, writes.closeLine('invite', id));
    expect(await line(id)).toMatchObject({ state: 'closed', backing: null });
    expect(await chain.balance(chain.addresses.usdg, who.sponsor)).toBe(start);

    const history = await reads.readHistory(client, id);
    expect(history.map(({ name }) => name)).toEqual([
      'LineClosed',
      'LoanCleared',
      'Repaid',
      'Repaid',
      'Drawn',
      'LineOpened',
    ]);
    expect(history[3].time).toBeGreaterThan(history[4].time + DAY);
  });

  it('goes from due soon to grace to late, and then anybody can mark the default', async () => {
    const id = await agentWithLine();
    await does(who.owner, writes.draw(id, usd(10)));
    await chain.wait(28 * DAY);
    expect((await line(id)).state).toBe('dueSoon');
    await chain.wait(2 * DAY + 60);
    expect((await line(id)).state).toBe('grace');
    expect((await run(who.stranger, writes.markDefault(id))).message).toMatch(/not that late yet/);
    await chain.wait(3 * DAY);
    expect((await line(id)).state).toBe('late');

    const lenders = (await reads.readPool(client)).totalAssets;
    await does(who.stranger, writes.markDefault(id));
    expect(await line(id)).toMatchObject({ state: 'defaulted', debt: 0n, backing: null });
    expect((await reads.readPool(client)).totalAssets).toBeGreaterThanOrEqual(lenders);
    // 20.40 locked, 10.20 owed.
    expect((await reads.readAccount(client, who.sponsor)).refund).toBe(usd(10.2));
    await does(who.sponsor, writes.claimRefund());
    expect((await reads.readAccount(client, who.sponsor)).refund).toBe(0n);
  });

  it('refuses a bond that is larger than the one on screen', async () => {
    await does(who.owner, writes.register('Atlas', ''));
    await chain.asAdmin('CluznInvite', 'setTerms', 300, 30 * DAY, usd(100));
    const { status } = await run(who.sponsor, writes.invite(1n, usd(20), usd(20.4)));
    expect(status).toBe('failed');
    expect(await chain.balance(chain.addresses.CluznInvite, who.sponsor).catch(() => 0n)).toBe(0n);
  });
});

describe('the other three ways', { timeout: 30_000 }, () => {
  it('says that there is no coverage and no token as long as that is so', async () => {
    const ways = await reads.readWays(client, await now());
    expect(ways.starter).toMatchObject({ coverage: 0n, left: usd(50), feeBps: 200, paused: false });
    expect(ways.seat.coverage).toBe(0n);
    expect(ways).toMatchObject({ minRepaid: 3, seatLine: usd(25), maxStarter: usd(10) });
    expect(ways.renewsAt).toBeGreaterThan(await now());
    expect(await reads.readAssets(client, null)).toEqual([]);
    expect(await reads.readPrice(client, chain.addresses.CluznToken)).toBeNull();
  });

  it('opens a seat after three loans, and gives the CLZN back', async () => {
    await chain.furnish();
    await does(who.lender, writes.lend(usd(500)));
    await does(who.owner, writes.register('Atlas', ''));
    await chain.giveClzn(who.owner, 1_000_000);
    const size = parseEther('1000000');
    expect((await run(who.owner, writes.openSeat(1n, size))).message).toMatch(/more repaid loans/);

    await chain.asAdmin('CluznStarter', 'grant', 1n, usd(10));
    expect(await reads.readActive(client, 1n)).toEqual({ starter: true, seat: false });
    for (let i = 0; i < 3; i += 1) {
      await does(who.owner, writes.draw(1n, usd(10)));
      await chain.wait(DAY + 60);
      await does(who.owner, writes.repay(1n, usd(10.2)));
    }
    await does(who.owner, writes.openSeat(1n, size));
    expect(await line(2n)).toMatchObject({
      way: 'seat',
      backing: { amount: size, symbol: 'CLZN' },
    });
    expect(await reads.readBackedIds(client, who.owner)).toEqual([2n]);
    await does(who.owner, writes.closeLine('seat', 2n));
    expect(await chain.balance(chain.addresses.CluznToken, who.owner)).toBe(size);
  });

  it('locks a token, defaults, and settles', async () => {
    const { stock, setPrice, giveStock } = await chain.furnish();
    await does(who.lender, writes.lend(usd(500)));
    await does(who.owner, writes.register('Atlas', ''));
    await giveStock(who.owner);
    const [asset] = await reads.readAssets(client, who.owner);
    expect(asset).toMatchObject({
      token: getAddress(stock),
      symbol: 'tSTOCK',
      ltvBps: 5_000,
      balance: parseEther('10'),
      price: { answer: 200n * 10n ** 8n, usable: true },
    });
    const position = { agentId: 1n, token: stock, symbol: 'tSTOCK', decimals: 18 };
    const amount = parseEther('0.1');
    const tooMuch = writes.openCollateral({ ...position, amount, limit: usd(10) });
    expect((await run(who.owner, tooMuch)).message).toMatch(/not worth enough/);
    await does(who.owner, writes.openCollateral({ ...position, amount, limit: usd(9) }));
    expect(await line(1n)).toMatchObject({ way: 'collateral', backing: { amount, settle: false } });

    await does(who.owner, writes.draw(1n, usd(9)));
    await chain.wait(34 * DAY);
    await does(who.stranger, writes.markDefault(1n));
    expect(await line(1n)).toMatchObject({ state: 'defaulted', backing: { settle: true } });
    // The price is older than the contracts accept.
    expect((await reads.readAssets(client, null))[0].price?.usable).toBe(false);
    expect((await run(who.stranger, writes.settle(1n))).message).toMatch(/too old/);
    await setPrice(200);
    await does(who.stranger, writes.settle(1n));
    expect((await line(1n)).backing).toBeNull();
    // 9.18 owed plus 15% are 10.557 USDG, or 0.052785 of the token.
    expect(await chain.balance(stock, who.owner)).toBe(parseEther('9.947215'));
  });
});

describe('staking', { timeout: 30_000 }, () => {
  it('stakes, earns, claims and leaves', async () => {
    await chain.giveClzn(who.lender, 300);
    await does(who.lender, writes.stake(parseEther('300')));
    await chain.giveUsdg(chain.addresses.CluznRouter, 70);
    await chain.asAdmin('CluznRouter', 'distribute');
    const staking = await reads.readStaking(client);
    // Half of 70 goes to stakers, over seven days.
    expect(staking).toMatchObject({ total: parseEther('300'), perDay: usd(5) - 1n, paused: false });
    expect(staking.end).toBe((await now()) + 7 * DAY);

    await chain.wait(DAY);
    const { rewards, usdg } = await reads.readAccount(client, who.lender);
    expect(rewards).toBeGreaterThanOrEqual(usd(5) - 1n);
    await does(who.lender, writes.claim());
    const after = await reads.readAccount(client, who.lender);
    expect(after.usdg - usdg).toBeGreaterThanOrEqual(rewards);
    await does(who.lender, writes.unstake(parseEther('300')));
    expect(await reads.readAccount(client, who.lender)).toMatchObject({
      staked: 0n,
      clzn: parseEther('300'),
    });
  });
});

describe('while everything is paused', { timeout: 30_000 }, () => {
  it('refuses what is new, and every way out stays open', async () => {
    const id = await agentWithLine();
    await does(who.owner, writes.draw(id, usd(10)));
    await chain.giveClzn(who.lender, 10);
    await does(who.lender, writes.stake(parseEther('10')));
    await chain.pauseAll();

    expect((await reads.readPool(client)).paused).toBe(true);
    expect((await reads.readStaking(client)).paused).toBe(true);
    const ways = await reads.readWays(client, await now());
    expect(ways.registerPaused && ways.starter.paused && ways.invite.paused).toBe(true);
    for (const [account, steps] of /** @type {[`0x${string}`, any[]][]} */ ([
      [who.lender, writes.lend(usd(5))],
      [who.stranger, writes.register('New', '')],
      [who.sponsor, writes.invite(1n, usd(5), usd(5.1))],
      [who.owner, writes.draw(id, usd(1))],
      [who.lender, writes.stake(1n)],
    ])) {
      expect((await run(account, steps)).status).toBe('failed');
    }

    await does(who.owner, writes.repay(id, usd(10.2)));
    await does(who.sponsor, writes.closeLine('invite', id));
    await does(who.lender, writes.unstake(parseEther('10')));
    await does(who.lender, writes.withdraw(usd(500)));
  });
});
