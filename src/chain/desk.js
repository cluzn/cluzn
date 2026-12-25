// What the GPU desk and the operator console read. Amounts are BigInt in base units, times are seconds.
import { DEFAULT_GPU_TERMS } from '../domain/compute.js';
import { BACKERS, contract, read } from './contracts.js';

/** @typedef {import('./contracts.js').Client} Client */
/** @typedef {import('./contracts.js').Contract} Contract */
/** @typedef {import('./contracts.js').Hex} Hex */

const STATUS = /** @type {const} */ (['none', 'requested', 'running', 'settled', 'cancelled']);

/** Every model with its price, and how minutes are sold. @param {Client} client */
export async function readDesk(client) {
  const [count, paused, refundFeeBps, priceMaxAge, terms] = await Promise.all([
    read(client, 'CluznCompute', 'gpuCount'),
    read(client, 'CluznCompute', 'paused'),
    read(client, 'CluznCompute', 'refundFeeBps'),
    read(client, 'CluznCompute', 'priceMaxAge'),
    Promise.all(
      DEFAULT_GPU_TERMS.map(async ({ days }) => {
        const [allowed, premiumBps] = await Promise.all([
          read(client, 'CluznCompute', 'termAllowed', BigInt(days)),
          read(client, 'CluznCompute', 'termPremiumBps', BigInt(days)),
        ]);
        return { days, allowed, premiumBps: Number(premiumBps) };
      }),
    ),
  ]);
  const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
  const gpus = await Promise.all(
    ids.map(async (id) => {
      const [[name, price, updatedAt, enabled], changedAt] = await Promise.all([
        read(client, 'CluznCompute', 'gpus', id),
        read(client, 'CluznCompute', 'lastPriceChange', id),
      ]);
      return {
        id,
        name: /** @type {string} */ (name),
        price: /** @type {bigint} */ (price),
        /** When the price was last confirmed. The contract sells only for a day after that. */
        updatedAt: Number(updatedAt),
        /** When it last became a different one. */
        changedAt: Number(changedAt),
        enabled: /** @type {boolean} */ (enabled),
      };
    }),
  );
  return {
    gpus,
    terms: terms.filter(({ allowed }) => allowed),
    paused: /** @type {boolean} */ (paused),
    refundFeeBps: Number(refundFeeBps),
    priceMaxAge: Number(priceMaxAge),
  };
}
/** @typedef {Awaited<ReturnType<typeof readDesk>>} Desk */
/** @typedef {Desk['gpus'][number]} DeskGpu */

/** What the contract asks for these minutes right now.
 * @param {Client} client @param {{ gpuId: bigint, minutes: number, days: number }} wish @returns {Promise<bigint>} */
export const readQuote = (client, { gpuId, minutes, days }) =>
  read(client, 'CluznCompute', 'quote', gpuId, minutes, BigInt(days));

/** @param {Client} client @param {bigint} id */
export async function readJob(client, id) {
  const raw = await read(client, 'CluznCompute', 'job', id);
  return {
    id,
    orderId: /** @type {bigint} */ (raw.orderId),
    status: STATUS[raw.status],
    minutesHeld: Number(raw.minutesHeld),
    minutesUsed: Number(raw.minutesUsed),
    requestedAt: Number(raw.requestedAt),
    startedAt: Number(raw.startedAt),
  };
}
/** @typedef {Awaited<ReturnType<typeof readJob>>} Job */

/** The orders of an account with their jobs, the newest first. @param {Client} client @param {Hex} account */
export async function readOrders(client, account) {
  /** @type {bigint[]} */
  const ids = await read(client, 'CluznCompute', 'ordersOf', account);
  const orders = await Promise.all(
    ids.map(async (id) => {
      const [raw, jobIds] = await Promise.all([
        read(client, 'CluznCompute', 'order', id),
        read(client, 'CluznCompute', 'jobsOf', id),
      ]);
      const jobs = await Promise.all(
        jobIds.map((/** @type {bigint} */ job) => readJob(client, job)),
      );
      const total = Number(raw.minutesTotal);
      const used = Number(raw.minutesUsed);
      const held = Number(raw.minutesInJobs);
      return {
        id,
        gpuId: BigInt(raw.gpuId),
        expiresAt: Number(raw.expiresAt),
        closed: /** @type {boolean} */ (raw.closed),
        minutes: { total, used, held, left: total - used - held },
        paid: /** @type {bigint} */ (raw.paid),
        released: /** @type {bigint} */ (raw.released),
        jobs: jobs.reverse(),
      };
    }),
  );
  return orders.reverse();
}
/** @typedef {Awaited<ReturnType<typeof readOrders>>[number]} Order */

// ----------------------------------------------------------------------------------- operator

const ROLES = /** @type {const} */ ({
  sponsor: ['CluznStarter', 'SPONSOR_ROLE'],
  price: ['CluznCompute', 'PRICE_ROLE'],
  gpu: ['CluznCompute', 'DEFAULT_ADMIN_ROLE'],
  operator: ['CluznCompute', 'OPERATOR_ROLE'],
  guardian: ['CluznGuard', 'GUARDIAN_ROLE'],
});
/** @typedef {keyof typeof ROLES} Role */

/** What the contracts let this account do. @param {Client} client @param {Hex} account */
export async function readRoles(client, account) {
  const entries = await Promise.all(
    /** @type {[Role, readonly [Contract, string]][]} */ (Object.entries(ROLES)).map(
      async ([name, [where, role]]) => [
        name,
        await read(client, where, 'hasRole', await read(client, where, role), account),
      ],
    ),
  );
  return /** @type {Record<Role, boolean>} */ (Object.fromEntries(entries));
}

/** What stands behind the lines, and which fees wait. @param {Client} client */
export async function readTreasury(client) {
  const [backing, poolFees, revenue, waiting, least, last, routerPaused, targets] =
    await Promise.all([
      Promise.all(
        /** @type {import('./contracts.js').Way[]} */ (Object.keys(BACKERS)).map(async (way) => {
          const [free, locked] = await Promise.all([
            read(client, BACKERS[way], 'freeCoverage'),
            read(client, BACKERS[way], 'lockedCoverage'),
          ]);
          return {
            way,
            free: /** @type {bigint} */ (free),
            locked: /** @type {bigint} */ (locked),
          };
        }),
      ),
      read(client, 'CluznPool', 'protocolFees'),
      read(client, 'CluznCompute', 'revenue'),
      read(client, 'usdg', 'balanceOf', contract('CluznRouter').address),
      read(client, 'CluznRouter', 'minDistribution'),
      read(client, 'CluznRouter', 'lastDistribution'),
      read(client, 'CluznRouter', 'paused'),
      read(client, 'CluznGuard', 'targets'),
    ]);
  return {
    backing,
    poolFees: /** @type {bigint} */ (poolFees),
    revenue: /** @type {bigint} */ (revenue),
    router: {
      waiting: /** @type {bigint} */ (waiting),
      least: /** @type {bigint} */ (least),
      /** When it can pay out again. */
      nextAt: Number(last) + 86_400,
      paused: /** @type {boolean} */ (routerPaused),
    },
    /** How many contracts the guard stops at once. */
    guarded: /** @type {Hex[]} */ (targets).length,
  };
}
/** @typedef {Awaited<ReturnType<typeof readTreasury>>} Treasury */
