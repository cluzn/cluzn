// What the screens of the app show. Every function asks everything at the same moment, so that it
// arrives as one call. Amounts are BigInt in base units, times are seconds as on the chain.
import { erc20Abi, parseAbi, toEventSelector } from 'viem';
import { ceilDiv, lineState } from '../domain/loan.js';
import { BACKERS, contract, read, same } from './contracts.js';
import { asTopic, createScanner } from './logs.js';

/** @typedef {import('./contracts.js').Client} Client */
/** @typedef {import('./contracts.js').Hex} Hex */
/** @typedef {import('./contracts.js').Way} Way */

const EPOCH = 7 * 86_400;
const WAYS = /** @type {Way[]} */ (Object.keys(BACKERS));
const ZERO = '0x0000000000000000000000000000000000000000';
const FEED = parseAbi([
  'function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)',
]);

/** @param {Client} client */
export async function readPool(client) {
  const [view, maxUtilizationBps, maxLine, protocolFeeBps] = await Promise.all([
    read(client, 'CluznLens', 'poolView'),
    read(client, 'CluznPool', 'maxUtilizationBps'),
    read(client, 'CluznPool', 'maxLine'),
    read(client, 'CluznPool', 'protocolFeeBps'),
  ]);
  const room = view.depositCap - view.totalAssets;
  return {
    totalAssets: /** @type {bigint} */ (view.totalAssets),
    idle: /** @type {bigint} */ (view.idle),
    principal: /** @type {bigint} */ (view.totalPrincipal),
    lockedProfit: /** @type {bigint} */ (view.lockedProfit),
    depositCap: /** @type {bigint} */ (view.depositCap),
    /** What can still be lent before the pool is full. */
    room: /** @type {bigint} */ (room > 0n ? room : 0n),
    sharePrice: /** @type {bigint} */ (view.sharePrice),
    paused: view.paused,
    maxUtilizationBps: Number(maxUtilizationBps),
    maxLine: /** @type {bigint} */ (maxLine),
    protocolFeeBps: Number(protocolFeeBps),
  };
}
/** @typedef {Awaited<ReturnType<typeof readPool>>} Pool */

/** @param {Client} client @param {Hex} account */
export async function readAccount(client, account) {
  const [view, usdg, clzn, refund] = await Promise.all([
    read(client, 'CluznLens', 'accountView', account),
    read(client, 'usdg', 'balanceOf', account),
    read(client, 'CluznToken', 'balanceOf', account),
    read(client, 'CluznInvite', 'refundOf', account),
  ]);
  return {
    account,
    usdg,
    clzn,
    shares: /** @type {bigint} */ (view.poolShares),
    lent: /** @type {bigint} */ (view.poolAssets),
    withdrawable: /** @type {bigint} */ (view.withdrawable),
    staked: /** @type {bigint} */ (view.staked),
    rewards: /** @type {bigint} */ (view.stakingRewards),
    /** Bonds of a sponsor that a default left over. */
    refund,
    orderIds: [...view.orderIds],
  };
}
/** @typedef {Awaited<ReturnType<typeof readAccount>>} Account */

/** What an account put into the pool, minus what it took out. @param {Client} client @param {Hex} account */
export async function readPut(client, account) {
  const { address, abi } = contract('CluznPool');
  const mine = asTopic(account);
  // The owner of the shares is in another place of each event.
  const [put, taken] = await Promise.all([
    scannerFor(`put:${account}`, () => ({
      address,
      abi,
      topics: [topicOf(abi, ['Deposit']), null, mine],
    }))(client),
    scannerFor(`taken:${account}`, () => ({
      address,
      abi,
      topics: [topicOf(abi, ['Withdraw']), null, null, mine],
    }))(client),
  ]);
  const sum = (/** @type {any[]} */ events) =>
    events
      .map(({ args }) => /** @type {bigint} */ (args.assets))
      .reduce((total, assets) => total + assets, 0n);
  return sum(put) - sum(taken);
}

/** @param {Client} client */
export async function readStaking(client) {
  const [total, rate, end, paused] = await Promise.all([
    read(client, 'CluznStaking', 'totalStaked'),
    read(client, 'CluznStaking', 'rewardRate'),
    read(client, 'CluznStaking', 'periodFinish'),
    read(client, 'CluznStaking', 'paused'),
  ]);
  // The rate is scaled by 1e36 and was rounded down, so one day is rounded up again.
  return { total, perDay: ceilDiv(rate * 86_400n, 10n ** 36n), end: Number(end), paused };
}

/** Minutes that can still be used. @param {Client} client @param {bigint[]} orderIds @param {number} now */
export async function readMinutes(client, orderIds, now) {
  const orders = await Promise.all(orderIds.map((id) => read(client, 'CluznCompute', 'order', id)));
  return orders
    .filter(({ closed, expiresAt }) => !closed && Number(expiresAt) > now)
    .reduce(
      (sum, { minutesTotal, minutesUsed, minutesInJobs }) =>
        sum + minutesTotal - minutesUsed - minutesInJobs,
      0,
    );
}

// ------------------------------------------------------------------------------------ agents

/** The first topic of events. @param {import('viem').Abi} abi @param {string[]} names */
const topicOf = (abi, names) =>
  names.map((name) => {
    const event = abi.find((item) => item.type === 'event' && item.name === name);
    if (!event) throw new Error(`There is no event ${name}`);
    return toEventSelector(/** @type {import('viem').AbiEvent} */ (event));
  });

/** One scanner for each question, kept while the page is open. */
const scanners = new Map();
/** @param {string} key @param {() => import('./logs.js').Filter} filter */
function scannerFor(key, filter) {
  if (!scanners.has(key)) scanners.set(key, createScanner(filter()));
  return scanners.get(key);
}

/** @param {any} view what CluznLens.agentView returns */
const describeAgent = ({ id, agent, record, score }) => ({
  id,
  name: agent.name,
  uri: agent.metadataURI,
  owner: agent.owner,
  wallet: agent.wallet,
  pendingWallet: agent.pendingWallet === ZERO ? null : agent.pendingWallet,
  active: agent.active,
  blocked: agent.blocked,
  score: Number(score),
  repaid: record.repaid,
  defaults: record.defaults,
});
/** @typedef {ReturnType<typeof describeAgent>} Agent */

/** Null when there is no agent with this number. @param {Client} client @param {bigint} id */
export async function readAgent(client, id) {
  const view = await read(client, 'CluznLens', 'agentView', id);
  if (view.agent.owner === ZERO) return null;
  return { agent: describeAgent(view), lineIds: [...view.lineIds] };
}

/**
 * Every agent this account owns, signs for, or was asked to sign for.
 *
 * @param {Client} client
 * @param {Hex} account
 */
export async function readAgents(client, account) {
  const { address, abi } = contract('CluznRegistry');
  const scan = scannerFor(`people:${account}`, () => ({
    address,
    abi,
    topics: [
      topicOf(abi, ['AgentRegistered', 'OwnerChanged', 'WalletProposed']),
      null,
      asTopic(account),
    ],
  }));
  const [events, signsFor] = await Promise.all([
    scan(client),
    read(client, 'CluznRegistry', 'agentByWallet', account),
  ]);
  /** @type {Set<bigint>} */
  const ids = new Set(events.map((/** @type {any} */ { args }) => args.agentId));
  if (signsFor > 0n) ids.add(signsFor);
  const found = await Promise.all([...ids].map((id) => readAgent(client, id)));
  // An event only says what was true once. The contract decides.
  return found
    .filter((item) => item !== null)
    .filter(({ agent }) =>
      [agent.owner, agent.wallet, agent.pendingWallet].some((who) => same(account, who)),
    )
    .sort((a, b) => Number(b.agent.id - a.agent.id));
}

// ------------------------------------------------------------------------------------- lines

const STATUS = /** @type {const} */ (['none', 'open', 'drawn', 'defaulted', 'closed']);

/** @param {string} backer @returns {Way | null} */
const wayOf = (backer) => WAYS.find((way) => same(contract(BACKERS[way]).address, backer)) ?? null;

/** Who locked something for this line, and what. @param {Client} client @param {Way | null} way @param {bigint} id */
async function readBacking(client, way, id) {
  if (way === 'invite') {
    const [holder, amount] = await Promise.all([
      read(client, 'CluznInvite', 'sponsorOf', id),
      read(client, 'CluznInvite', 'coverageOf', id),
    ]);
    return { holder, amount, symbol: 'USDG', decimals: 6, settle: false };
  }
  if (way === 'seat') {
    const [, holder, amount] = await read(client, 'CluznSeats', 'seats', id);
    return { holder, amount, symbol: 'CLZN', decimals: 18, settle: false };
  }
  if (way === 'collateral') {
    const position = await read(client, 'CluznCollateral', 'positions', id);
    const [holder, token, amount, owed] = position;
    if (holder === ZERO) return null;
    return { holder, amount, ...(await readToken(client, token)), settle: owed > 0n };
  }
  return null;
}

/** @param {Client} client @param {Hex} address */
async function readToken(client, address) {
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  return { symbol, decimals };
}

/**
 * Null when there is no line with this number.
 *
 * @param {Client} client
 * @param {bigint} id
 * @param {number} now seconds, the clock of the chain
 */
export async function readLine(client, id, now) {
  const raw = await read(client, 'CluznPool', 'line', id);
  if (raw.status === 0) return null;
  const way = wayOf(raw.backer);
  const backing = await readBacking(client, way, id);
  const dueAt = Number(raw.dueAt);
  const status = STATUS[raw.status];
  return {
    id,
    agentId: raw.agentId,
    way,
    state: lineState({ status, dueAt }, now),
    limit: raw.limit,
    feeBps: Number(raw.feeBps),
    term: Number(raw.term),
    dueAt,
    drawn: raw.drawn,
    principal: raw.principal,
    fee: raw.fee,
    debt: raw.principal + raw.fee,
    backing: backing && backing.holder !== ZERO ? backing : null,
  };
}
/** @typedef {NonNullable<Awaited<ReturnType<typeof readLine>>>} Line */

/** Lines this account put something behind, for agents of anybody. @param {Client} client @param {Hex} account */
export async function readBackedIds(client, account) {
  const names = /** @type {const} */ (['CluznInvite', 'CluznSeats', 'CluznCollateral']);
  const scan = scannerFor(`backed:${account}`, () => {
    const abi = names.flatMap((name) => contract(name).abi.filter(({ type }) => type === 'event'));
    return {
      address: names.map((name) => contract(name).address),
      abi,
      topics: [
        topicOf(abi, ['Invited', 'SeatOpened', 'PositionOpened']),
        null,
        null,
        asTopic(account),
      ],
    };
  });
  const events = await scan(client);
  return events.map((/** @type {any} */ { args }) => /** @type {bigint} */ (args.lineId));
}

/** Everything that happened to one line, newest first, with the time of its block.
 * @param {Client} client @param {bigint} id */
export async function readHistory(client, id) {
  const { address, abi } = contract('CluznPool');
  const events = await scannerFor(`line:${id}`, () => ({
    address,
    abi,
    topics: [
      topicOf(abi, ['LineOpened', 'Drawn', 'Repaid', 'LoanCleared', 'Defaulted', 'LineClosed']),
      /** @type {Hex} */ (`0x${id.toString(16).padStart(64, '0')}`),
    ],
  }))(client);
  const blocks = [...new Set(events.map((/** @type {any} */ { blockNumber }) => blockNumber))];
  const times = new Map(
    await Promise.all(
      blocks.map(async (blockNumber) => {
        const { timestamp } = await client.getBlock({ blockNumber });
        return /** @type {const} */ ([blockNumber, Number(timestamp)]);
      }),
    ),
  );
  return events
    .map((/** @type {any} */ { eventName, args, blockNumber, transactionHash }) => ({
      name: eventName,
      args,
      hash: transactionHash,
      time: /** @type {number} */ (times.get(blockNumber)),
    }))
    .reverse();
}

/**
 * Everything about agents and lines that concerns one account: its own, and what it backs for others.
 *
 * @param {Client} client @param {Hex} account @param {number} now
 */
export async function readMine(client, account, now) {
  const [mine, backed] = await Promise.all([
    readAgents(client, account),
    readBackedIds(client, account),
  ]);
  const ids = [...new Set([...mine.flatMap(({ lineIds }) => lineIds), ...backed])];
  const found = (await Promise.all(ids.map((id) => readLine(client, id, now)))).filter(
    (line) => line !== null,
  );
  const agents = mine.map(({ agent }) => agent);
  const others = [...new Set(found.map(({ agentId }) => agentId))].filter(
    (id) => !agents.some((agent) => agent.id === id),
  );
  const known = [
    ...agents,
    ...(await Promise.all(others.map((id) => readAgent(client, id)))).flatMap(
      (item) => item?.agent ?? [],
    ),
  ];
  const lines = found.flatMap((line) => {
    const agent = known.find(({ id }) => id === line.agentId);
    return agent ? { ...line, agent } : [];
  });
  return { agents, lines };
}
/** @typedef {Awaited<ReturnType<typeof readMine>>} Mine */
/** @typedef {Mine['lines'][number]} OwnLine a line together with its agent */

// -------------------------------------------------------------------------------- ways to a line

/** The live terms of all four. @param {Client} client @param {number} now */
export async function readWays(client, now) {
  const epoch = BigInt(Math.floor(now / EPOCH));
  const entries = await Promise.all(
    WAYS.map(async (way) => {
      const name = BACKERS[way];
      const [feeBps, term, weekly, opened, coverage, paused] = await Promise.all([
        read(client, name, 'feeBps'),
        read(client, name, 'term'),
        read(client, name, 'epochLimit'),
        read(client, name, 'openedInEpoch', epoch),
        read(client, name, 'freeCoverage'),
        read(client, name, 'paused'),
      ]);
      const left = weekly > opened ? weekly - opened : 0n;
      return [way, { feeBps: Number(feeBps), term: Number(term), left, coverage, paused }];
    }),
  );
  const [maxStarter, seatSize, seatLine, minRepaid, registerPaused] = await Promise.all([
    read(client, 'CluznStarter', 'maxStarter'),
    read(client, 'CluznSeats', 'seatSize'),
    read(client, 'CluznSeats', 'seatLine'),
    read(client, 'CluznSeats', 'minRepaid'),
    read(client, 'CluznRegistry', 'paused'),
  ]);
  return {
    .../** @type {Record<Way, Terms>} */ (Object.fromEntries(entries)),
    /** When the weekly limits start again. */
    renewsAt: Number(epoch + 1n) * EPOCH,
    maxStarter: /** @type {bigint} */ (maxStarter),
    seatSize: /** @type {bigint} */ (seatSize),
    seatLine: /** @type {bigint} */ (seatLine),
    minRepaid: Number(minRepaid),
    registerPaused,
  };
}
/** @typedef {{ feeBps: number, term: number, left: bigint, coverage: bigint, paused: boolean }} Terms */
/** @typedef {Awaited<ReturnType<typeof readWays>>} Ways */

/** Which backing an agent already has. @param {Client} client @param {bigint} agentId */
export async function readActive(client, agentId) {
  const [starter, seat] = await Promise.all([
    read(client, 'CluznStarter', 'activeLine', agentId),
    read(client, 'CluznSeats', 'activeSeat', agentId),
  ]);
  return { starter: starter > 0n, seat: seat > 0n };
}

/**
 * The newest price of a token in USD, and whether the contracts would use it now. Null without a feed.
 *
 * @param {Client} client
 * @param {Hex} token
 */
export async function readPrice(client, token) {
  const [feed, , , decimals] = await read(client, 'CluznPriceBook', 'feeds', token);
  if (feed === ZERO) return null;
  const [round, usable] = await Promise.all([
    client.readContract({ address: feed, abi: FEED, functionName: 'latestRoundData' }),
    // It refuses old and strange prices. The reason is the same for every way to ask.
    read(client, 'CluznPriceBook', 'price', token).then(
      () => true,
      () => false,
    ),
  ]);
  const [, answer, , updatedAt] = round;
  return {
    answer: /** @type {bigint} */ (answer),
    decimals: Number(decimals),
    updatedAt: Number(updatedAt),
    usable,
  };
}
/** @typedef {NonNullable<Awaited<ReturnType<typeof readPrice>>>} Price */

/** The tokens that can be locked right now. @param {Client} client @param {Hex | null} account */
export async function readAssets(client, account) {
  const { address, abi } = contract('CluznCollateral');
  const events = await scannerFor('assets', () => ({
    address,
    abi,
    topics: [topicOf(abi, ['AssetSet'])],
  }))(client);
  const tokens = [
    ...new Set(events.map((/** @type {any} */ { args }) => /** @type {Hex} */ (args.token))),
  ];
  const all = await Promise.all(
    tokens.map(async (token) => {
      const [asset, info, price, balance] = await Promise.all([
        read(client, 'CluznCollateral', 'assets', token),
        readToken(client, token),
        readPrice(client, token),
        account
          ? client.readContract({
              address: token,
              abi: erc20Abi,
              functionName: 'balanceOf',
              args: [account],
            })
          : null,
      ]);
      const [enabled, ltvBps, most, covered] = asset;
      const room = most > covered ? most - covered : 0n;
      return {
        token,
        enabled,
        ltvBps: Number(ltvBps),
        room: /** @type {bigint} */ (room),
        ...info,
        price,
        balance,
      };
    }),
  );
  return all.filter(({ enabled }) => enabled);
}
/** @typedef {Awaited<ReturnType<typeof readAssets>>[number]} Asset */
