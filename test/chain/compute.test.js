// The whole life of a machine on the chain in memory: the steps of the browser, the operator service and
// a provider that is made up. With a database when there is one, because the service needs it.
import { randomBytes } from 'node:crypto';
import { createPublicClient, custom } from 'viem';
import { robinhood } from 'viem/chains';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from '../../db/migrate.js';
import { ROLES } from '../../scripts/contracts/roles.js';
import { newToken, sha256 } from '../../server/auth/cookie.js';
import { createChainReader } from '../../server/chain.js';
import { createDb } from '../../server/db.js';
import { createFieldCrypto } from '../../server/field-crypto.js';
import { addSession, findSession } from '../../server/repo/auth.js';
import { addSpec, findMachine, placeOf } from '../../server/repo/machines.js';
import { listProposals } from '../../server/repo/prices.js';
import { mostFor, quoteMinutes, refundOf } from '../../src/domain/compute.js';
import { hashSpec, newSalt } from '../../src/domain/spec.js';
import { createComputeService } from '../../worker/compute/service.js';
import { signerWith } from '../../worker/compute/signer.js';
import { OWNER, createTestDatabase } from '../db/setup.js';
import { startLocalChain, usd } from './local.js';

const HOUR = 3_600;
const DAY = 86_400;
const PRICE = 500_000n;
const CONNECTION = { host: '203.0.113.7', port: 22022, user: 'root' };

/** @type {import('./local.js').LocalChain} */
let chain;
/** @type {`0x${string}`} */
let buyer;
/** @type {`0x${string}`} */
let operator;
/** @type {typeof import('../../src/chain/desk.js')} */
let desk;
/** @type {typeof import('../../src/chain/writes.js')} */
let writes;
/** @type {typeof import('../../src/wallet/tx.js')} */
let tx;
/** @type {import('viem').PublicClient} */
let client;
/** @type {string} */
let clean;

beforeAll(async () => {
  vi.stubEnv('VITE_CHAIN', 'mainnet');
  vi.resetModules();
  chain = await startLocalChain();
  desk = await import('../../src/chain/desk.js');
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
  buyer = await chain.actAs(`0x${'1'.repeat(40)}`);
  operator = await chain.actAs(`0x${'2'.repeat(40)}`);
  await chain.giveUsdg(buyer, 1_000);
  await chain.asAdmin('CluznCompute', 'grantRole', ROLES.OPERATOR_ROLE, operator);
  await chain.asAdmin('CluznCompute', 'addGpu', 'RTX 4090', PRICE);
}, 60_000);
beforeEach(async () => {
  clean = await chain.snapshot();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => chain.restore(clean));

const now = async () => Number((await client.getBlock()).timestamp);

/** @param {`0x${string}`} account @param {import('../../src/wallet/tx.js').Step[]} steps */
async function run(account, steps) {
  const values = new Map();
  const { runSteps } = tx.createTransactions({
    wallet: /** @type {any} */ ({
      get: () => ({ status: 'connected', address: account }),
      client: async () => ({
        reader: () => client,
        write: (/** @type {any} */ request) => chain.wallet.writeContract(request),
      }),
    }),
    chainId: robinhood.id,
    storage: {
      getItem: (/** @type {string} */ key) => values.get(key) ?? null,
      setItem: (/** @type {string} */ key, /** @type {string} */ value) => values.set(key, value),
      removeItem: (/** @type {string} */ key) => values.delete(key),
    },
    onConfirmed: () => {},
  });
  return runSteps(steps);
}
/** @param {`0x${string}`} account @param {import('../../src/wallet/tx.js').Step[]} steps */
async function does(account, steps) {
  const outcome = await run(account, steps);
  expect(outcome).toMatchObject({ status: 'confirmed' });
  return /** @type {`0x${string}`} */ (outcome.hash);
}
/** @param {number} hours */
async function buy(hours, days = 30) {
  const wish = { gpuId: 1n, minutes: hours * 60, days };
  const cost = await desk.readQuote(client, wish);
  await does(buyer, writes.buyMinutes({ ...wish, most: mostFor(cost), what: 'time' }));
  return cost;
}
const orders = () => desk.readOrders(client, buyer);
const request = (
  /** @type {number} */ minutes,
  specHash = /** @type {any} */ (`0x${'11'.repeat(32)}`),
) => does(buyer, [writes.requestJob({ orderId: 1n, minutes, specHash })]);

describe('the desk', { timeout: 30_000 }, () => {
  it('shows what is on sale, and counts like the contract', async () => {
    const found = await desk.readDesk(client);
    expect(found).toMatchObject({
      gpus: [{ id: 1n, name: 'RTX 4090', price: PRICE, enabled: true }],
      terms: [
        { days: 30, premiumBps: 0 },
        { days: 90, premiumBps: 300 },
        { days: 180, premiumBps: 600 },
      ],
      paused: false,
      refundFeeBps: 200,
      priceMaxAge: DAY,
    });
    for (const { days, premiumBps } of found.terms) {
      const minutes = 7 * 60;
      expect(await desk.readQuote(client, { gpuId: 1n, minutes, days })).toBe(
        quoteMinutes(PRICE, minutes, premiumBps),
      );
    }
  });

  it('never takes more than the maximum', async () => {
    const wish = { gpuId: 1n, minutes: 600, days: 30 };
    const cost = await desk.readQuote(client, wish);
    await chain.wait(2 * HOUR);
    await chain.asAdmin('CluznCompute', 'setPrice', 1n, (PRICE * 110n) / 100n, true);
    const steps = writes.buyMinutes({ ...wish, most: mostFor(cost), what: 'time' });
    expect(await run(buyer, steps)).toMatchObject({ status: 'failed' });
    expect(await chain.balance(chain.addresses.usdg, buyer)).toBe(usd(1_000));
    expect(await orders()).toEqual([]);
  });

  it('cancels before the start, and takes minutes back after a missed settle window', async () => {
    await buy(10);
    await request(60);
    await does(buyer, writes.cancelJob(1n, 'Cancel'));
    expect((await orders())[0].minutes).toEqual({ total: 600, used: 0, held: 0, left: 600 });

    await request(60);
    await does(operator, writes.startJob(2n));
    expect(await run(buyer, writes.cancelJob(2n, 'Too early'))).toMatchObject({ status: 'failed' });
    await chain.wait(HOUR + DAY + 5);
    await does(buyer, writes.cancelJob(2n, 'Back'));
    const [order] = await orders();
    expect(order.minutes.left).toBe(600);
    expect(order.jobs.map(({ status }) => status)).toEqual(['cancelled', 'cancelled']);
  });

  it('pays back what the page shows, to the last unit', async () => {
    await buy(10);
    await request(61);
    await does(operator, writes.startJob(1n));
    await chain.wait(37 * 60);
    await does(operator, writes.settleJob(1n, 37));
    const [order] = await orders();
    expect(order.minutes).toEqual({ total: 600, used: 37, held: 0, left: 563 });
    const before = await chain.balance(chain.addresses.usdg, buyer);
    await does(buyer, writes.refundOrder(1n));
    const paid = (await chain.balance(chain.addresses.usdg, buyer)) - before;
    expect(paid).toBe(refundOf(order, 200).back);
    expect((await orders())[0].closed).toBe(true);
  });
});

describe('the console', { timeout: 30_000 }, () => {
  it('knows the roles, the coverage and the fees, and moves them', async () => {
    const { admin, guardian } = chain;
    expect(await desk.readRoles(client, admin)).toEqual({
      sponsor: true,
      price: true,
      gpu: true,
      operator: false,
      guardian: false,
    });
    expect(await desk.readRoles(client, guardian)).toMatchObject({ guardian: true, price: false });
    await chain.furnish();
    await chain.send(buyer, 'CluznRegistry', chain.addresses.CluznRegistry, 'register', ['A', '']);
    await does(admin, writes.grantStarter(1n, usd(5)));

    await buy(100);
    await request(60);
    await does(operator, writes.startJob(1n));
    await chain.wait(HOUR);
    await does(operator, writes.settleJob(1n, 60));
    const treasury = await desk.readTreasury(client);
    expect(treasury.revenue).toBe(PRICE);
    const starter = treasury.backing.find(({ way }) => way === 'starter');
    expect(starter?.locked).toBe(usd(5.1));
    expect(treasury.guarded).toBeGreaterThan(5);
    await does(buyer, writes.sweepRevenue());
    await chain.giveUsdg(chain.addresses.CluznRouter, 20);
    const after = await desk.readTreasury(client);
    expect([after.revenue, after.router.waiting]).toEqual([0n, usd(20) + PRICE]);
    expect(after.router.nextAt).toBeLessThan(await now());
    await does(buyer, writes.distribute());
    expect((await desk.readTreasury(client)).router.waiting).toBe(0n);

    await does(guardian, writes.pauseAll());
    expect((await desk.readDesk(client)).paused).toBe(true);
    // Every way out stays open.
    await does(buyer, writes.refundOrder(1n));
  });

  it('reads what a transaction did', async () => {
    const reader = createChainReader({ chain: robinhood, urls: [], client });
    const wait = 2 * HOUR;
    await chain.wait(wait);
    const next = { gpuId: 1n, name: 'RTX 4090', price: PRICE + 1n, enabled: true };
    const hash = await does(chain.admin, writes.setPrice(next));
    expect(await reader.sent(hash)).toEqual({
      from: chain.admin.toLowerCase(),
      contract: 'CluznCompute',
      functionName: 'setPrice',
      args: [1n, PRICE + 1n, true],
    });
    expect(await reader.sent(`0x${'ab'.repeat(32)}`)).toBeNull();
    const other = await chain.wallet.sendTransaction({ account: buyer, to: operator, value: 1n });
    expect(await reader.sent(other)).toBeNull();
    expect(await reader.job(1n)).toBeNull();
    expect(await reader.order(1n)).toBeNull();
    expect(await reader.starterLine(1n)).toBe(0n);
  });
});

describe.skipIf(!OWNER)('from the order to the refund', { timeout: 90_000 }, () => {
  /** @type {Awaited<ReturnType<typeof createTestDatabase>>} */
  let place;
  /** @type {import('../../server/db.js').Db} */
  let db;
  let userId = '';
  const crypto = createFieldCrypto(randomBytes(32).toString('hex'));
  beforeAll(async () => {
    place = await createTestDatabase();
    await migrate(place.ownerUrl);
    db = createDb(await place.appUrl());
    const tokenHash = sha256(newToken());
    await addSession(db.sql, { wallet: buyer, tokenHash, userAgentHash: null, seconds: 600 });
    userId = (await findSession(db.sql, tokenHash)).user_id;
  }, 60_000);
  afterAll(async () => {
    await place?.remove();
  }, 60_000);

  it('buys, requests, starts, uses, settles and refunds the rest', async () => {
    /** @type {{ id: string, jobId: bigint, createdAt: number }[]} */
    const rented = [];
    let answers = false;
    /** @type {import('../../worker/compute/provider.js').Provider} */
    const provider = {
      name: 'runpod',
      automatic: true,
      sells: () => true,
      listOffers: async () => [{ gpuName: 'RTX 4090', price: 450_000n }],
      async create({ jobId, image, sshKey }) {
        expect([image, sshKey]).toEqual([spec.image, spec.sshKey]);
        rented.push({ id: `pod${jobId}`, jobId, createdAt: Date.now() });
        return `pod${jobId}`;
      },
      status: async (id) =>
        rented.some((machine) => machine.id === id)
          ? { state: 'running', connection: CONNECTION }
          : { state: 'gone' },
      async stop(id) {
        const at = rented.findIndex((machine) => machine.id === id);
        if (at >= 0) rented.splice(at, 1);
      },
      list: async () => rented,
    };
    let time = (await now()) * 1000;
    const service = createComputeService({
      db,
      reader: createChainReader({ chain: robinhood, urls: [], client }),
      crypto,
      provider,
      // The real one only signs on a test network. This is the same call, with an account of this chain.
      signer: signerWith(async (call) => {
        await chain.send(operator, 'CluznCompute', call.address, call.functionName, call.args);
      }, robinhood.id),
      probe: async () => answers,
      now: () => time,
    });
    const row = async () => {
      const found = await findMachine(db.sql, 1n);
      if (!found) throw new Error('The service does not know the job');
      return found;
    };

    const spec = { image: 'ubuntu:24.04', sshKey: 'ssh-ed25519 AAAA', salt: newSalt() };
    const specHash = hashSpec(spec);
    await addSpec(db.sql, { specHash, userId, ...spec });
    const cost = await buy(2);
    await request(60, specHash);

    await service.tick();
    expect(await row()).toMatchObject({ state: 'provisioning', providerId: 'pod1', buyer });
    expect((await desk.readJob(client, 1n)).status).toBe('requested');

    answers = true;
    await service.tick();
    expect(await row()).toMatchObject({ state: 'started' });
    const { startedAt, status } = await desk.readJob(client, 1n);
    expect(status).toBe('running');
    expect(crypto.open((await row()).connection ?? '', placeOf(1n))).toEqual(CONNECTION);

    // Nobody asks to stop, so it ends with its minutes.
    await chain.wait(HOUR);
    time = (startedAt + HOUR) * 1000;
    await service.tick();
    expect(await row()).toMatchObject({ state: 'settled', minutesUsed: 60, connection: null });
    expect(rented).toEqual([]);
    // Another round changes nothing.
    await service.tick();
    const [order] = await orders();
    expect(order.minutes).toEqual({ total: 120, used: 60, held: 0, left: 60 });
    expect(order.released).toBe(cost / 2n);

    await does(buyer, writes.refundOrder(1n));
    expect(await chain.balance(chain.addresses.usdg, buyer)).toBe(
      usd(1_000) - cost + refundOf(order, 200).back,
    );
    expect(await service.check()).toEqual([]);

    time += 2 * HOUR * 1000;
    expect(await service.proposePrices()).toBe(1);
    expect(await service.proposePrices()).toBe(0);
    expect(await listProposals(db.sql)).toMatchObject([{ proposed_price: '540000' }]);
  });
});
