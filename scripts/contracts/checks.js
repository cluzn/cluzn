// Compares deployed contracts with what they should be. It only reads.
import { readFileSync } from 'node:fs';
import { BaseError, ContractFunctionRevertedError, ContractFunctionZeroDataError } from 'viem';
import { formatClzn, formatUsdg } from '../../src/lib/money.js';
import { ROLES, readHolders } from './roles.js';

/**
 * todo: agreed to come later, so neither right nor wrong. info: worth knowing.
 *
 * @typedef {{ group: string, state: 'pass' | 'fail' | 'todo' | 'info', text: string, fix?: string }} Finding
 * @typedef {import('../../src/config/deployment.js').Deployment} Deployment
 */

const BACKERS = ['CluznStarter', 'CluznInvite', 'CluznSeats', 'CluznCollateral'];
/** The contracts CluznGuard must be able to stop. */
export const PAUSABLE = [
  'CluznRegistry',
  'CluznPool',
  ...BACKERS,
  'CluznCompute',
  'CluznStaking',
  'CluznRouter',
  'CluznBurner',
];
const WITHOUT_ROLES = ['usdg', 'CluznToken', 'CluznLens'];
const STATES = ['fail', 'todo', 'pass', 'info'];
const DAY = 86_400n;

/** The links a constructor sets. They can never be changed. @type {[string, string, string][]} */
const FIXED_LINKS = [
  ['CluznPool', 'asset', 'usdg'],
  ['CluznPool', 'registry', 'CluznRegistry'],
  ['CluznPool', 'score', 'CluznScore'],
  ...BACKERS.flatMap((backer) =>
    /** @type {[string, string, string][]} */ ([
      [backer, 'usdg', 'usdg'],
      [backer, 'pool', 'CluznPool'],
      [backer, 'registry', 'CluznRegistry'],
    ]),
  ),
  ['CluznStarter', 'score', 'CluznScore'],
  ['CluznSeats', 'score', 'CluznScore'],
  ['CluznSeats', 'clzn', 'CluznToken'],
  ['CluznCollateral', 'priceBook', 'CluznPriceBook'],
  ['CluznCompute', 'usdg', 'usdg'],
  ['CluznStaking', 'clzn', 'CluznToken'],
  ['CluznStaking', 'usdg', 'usdg'],
  ['CluznRouter', 'usdg', 'usdg'],
  ['CluznBurner', 'usdg', 'usdg'],
  ['CluznBurner', 'clzn', 'CluznToken'],
  ['CluznLens', 'registry', 'CluznRegistry'],
  ['CluznLens', 'score', 'CluznScore'],
  ['CluznLens', 'pool', 'CluznPool'],
  ['CluznLens', 'compute', 'CluznCompute'],
  ['CluznLens', 'staking', 'CluznStaking'],
];

/** @param {string} name */
const loadAbi = (name) => {
  // USDG is a plain ERC-20, and the functions read here are the same as those of our token.
  const file = name === 'usdg' ? 'CluznToken' : name;
  return JSON.parse(readFileSync(new URL(`../../abi/${file}.json`, import.meta.url), 'utf8'));
};

/** @param {string} a @param {unknown} b */
const same = (a, b) => typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

/** The contract answered, but not as ours would. Everything else is a problem of the connection. @param {unknown} error */
const isWrongContract = (error) =>
  error instanceof BaseError &&
  error.walk(
    (cause) =>
      cause instanceof ContractFunctionRevertedError ||
      cause instanceof ContractFunctionZeroDataError,
  ) !== null;

/** Parallel reads finish in any order, the report should not. @param {Finding[]} findings */
const inOrder = (findings) => {
  const groups = [...new Set(findings.map(({ group }) => group))];
  return findings.toSorted(
    (a, b) =>
      groups.indexOf(a.group) - groups.indexOf(b.group) ||
      STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
      a.text.localeCompare(b.text),
  );
};

/**
 * @param {import('viem').PublicClient} client
 * @param {{ addresses: Record<string, `0x${string}`>, expected: Deployment }} options
 * @returns {Promise<{ block: bigint, findings: Finding[] }>}
 */
export async function checkContracts(client, { addresses, expected }) {
  // Everything is read at one block, so that the answers belong together.
  const block = await client.getBlockNumber();
  /** @type {Finding[]} */
  const findings = [];

  /** @param {string} contract @param {string} functionName @param {unknown[]} [args] @returns {Promise<any>} */
  const read = async (contract, functionName, args = []) => {
    try {
      return await client.readContract({
        address: addresses[contract],
        abi: loadAbi(contract),
        functionName,
        args,
        blockNumber: block,
      });
    } catch (error) {
      if (isWrongContract(error)) return undefined;
      throw error;
    }
  };
  /** @param {string} group */
  const section = (group) => ({
    /** @param {boolean} right @param {string} text @param {string} [fix] */
    check: (right, text, fix) =>
      findings.push({ group, state: right ? 'pass' : 'fail', text, ...(right ? {} : { fix }) }),
    /** @param {'todo' | 'info'} state @param {string} text @param {string} [fix] */
    note: (state, text, fix) => findings.push({ group, state, text, ...(fix ? { fix } : {}) }),
  });
  /** @param {unknown} address */
  const label = (address) => {
    const known = Object.entries({
      ...addresses,
      'the treasury': expected.treasury,
      'the admin wallet': expected.admin,
      'the guardian wallet': expected.guardian,
    }).find(([, value]) => same(value, address));
    return known ? `${known[0]} (${address})` : String(address ?? 'no answer');
  };

  // ------------------------------------------------------------------ code
  const code = section('Code');
  await Promise.all(
    Object.entries(addresses).map(async ([name, address]) => {
      const bytes = await client.getCode({ address, blockNumber: block });
      code.check(
        Boolean(bytes && bytes !== '0x'),
        `${name} has code at ${address}`,
        `Nothing is deployed there. Check the address of ${name}.`,
      );
    }),
  );
  if (findings.some(({ state }) => state === 'fail')) return { block, findings: inOrder(findings) };

  const tokens = section('Tokens');
  const [usdgSymbol, usdgDecimals, symbol, decimals, supply] = await Promise.all([
    read('usdg', 'symbol'),
    read('usdg', 'decimals'),
    read('CluznToken', 'symbol'),
    read('CluznToken', 'decimals'),
    read('CluznToken', 'totalSupply'),
  ]);
  tokens.check(
    usdgSymbol === 'USDG' && usdgDecimals === 6,
    `usdg is ${usdgSymbol} with ${usdgDecimals} decimals`,
  );
  tokens.check(symbol === 'CLZN' && decimals === 18, `CluznToken is ${symbol} with ${decimals} decimals`);
  tokens.note('info', `CLZN supply: ${formatClzn(supply ?? 0n)}`);

  // ------------------------------------------------------------------ links
  const links = section('Links');
  await Promise.all(
    FIXED_LINKS.map(async ([contract, getter, target]) => {
      const found = await read(contract, getter);
      links.check(
        same(addresses[target], found),
        `${contract}.${getter} is ${label(found)}`,
        `It should be ${target} ${addresses[target]}. The constructor sets it, so ${contract} has to be deployed again.`,
      );
    }),
  );

  const [router, targets, computeRouter, seatTreasury, collateralTreasury, guardTargets] =
    await Promise.all([
      read('CluznPool', 'router'),
      Promise.all(['staking', 'burner', 'treasury'].map((name) => read('CluznRouter', name))),
      read('CluznCompute', 'router'),
      read('CluznSeats', 'treasury'),
      read('CluznCollateral', 'treasury'),
      read('CluznGuard', 'targets'),
    ]);
  links.check(
    same(addresses.CluznRouter, router),
    `CluznPool.router is ${label(router)}`,
    `CluznPool.setRouter(${addresses.CluznRouter})`,
  );
  const wantedTargets = [addresses.CluznStaking, addresses.CluznBurner, expected.treasury];
  ['staking', 'burner', 'treasury'].forEach((name, i) =>
    links.check(
      same(wantedTargets[i], targets[i]),
      `CluznRouter.${name} is ${label(targets[i])}`,
      `CluznRouter.setTargets(${wantedTargets.join(', ')})`,
    ),
  );
  const [maxAge, refundFee] = await Promise.all([
    read('CluznCompute', 'priceMaxAge'),
    read('CluznCompute', 'refundFeeBps'),
  ]);
  links.check(
    same(addresses.CluznRouter, computeRouter),
    `CluznCompute.router is ${label(computeRouter)}`,
    `CluznCompute.setSettings(${addresses.CluznRouter}, ${maxAge}, ${refundFee})`,
  );
  const [seatSize, seatLine, minRepaid] = await Promise.all(
    ['seatSize', 'seatLine', 'minRepaid'].map((name) => read('CluznSeats', name)),
  );
  links.check(
    same(expected.treasury, seatTreasury),
    `CluznSeats.treasury is ${label(seatTreasury)}`,
    `CluznSeats.setSeat(${seatSize}, ${seatLine}, ${minRepaid}, ${expected.treasury})`,
  );
  links.check(
    same(expected.treasury, collateralTreasury),
    `CluznCollateral.treasury is ${label(collateralTreasury)}`,
    `CluznCollateral.setTreasury(${expected.treasury})`,
  );
  const wantedPausable = PAUSABLE.map((name) => addresses[name]);
  const found = /** @type {string[]} */ (guardTargets ?? []);
  links.check(
    found.length === wantedPausable.length &&
      wantedPausable.every((address) => found.some((target) => same(address, target))),
    `CluznGuard.targets has ${found.length} entries, the ten contracts that can be paused`,
    `CluznGuard.setTargets([${wantedPausable.join(', ')}])`,
  );

  // ------------------------------------------------------------------ roles
  const roles = section('Roles');
  /** @param {string} contract @param {string} role @param {string} account */
  const hasRole = (contract, role, account) => read(contract, 'hasRole', [ROLES[role], account]);
  /** @type {[string, string, string][]} */
  const wantedRoles = [
    ...BACKERS.map((backer) => /** @type {[string, string, string]} */ (['CluznPool', 'BACKER_ROLE', backer])),
    ['CluznScore', 'POOL_ROLE', 'CluznPool'],
    ['CluznStaking', 'REWARDER_ROLE', 'CluznRouter'],
    ...PAUSABLE.map((name) => /** @type {[string, string, string]} */ ([name, 'PAUSER_ROLE', 'CluznGuard'])),
  ];
  await Promise.all(
    wantedRoles.map(async ([contract, role, holder]) => {
      const held = await hasRole(contract, role, addresses[holder]);
      roles.check(
        held === true,
        `${holder} has ${role} on ${contract}`,
        `${contract}.grantRole(${ROLES[role]}, ${addresses[holder]})`,
      );
    }),
  );
  roles.check(
    (await hasRole('CluznGuard', 'GUARDIAN_ROLE', expected.guardian)) === true,
    `The guardian wallet has GUARDIAN_ROLE on CluznGuard`,
    `CluznGuard.grantRole(${ROLES.GUARDIAN_ROLE}, ${expected.guardian})`,
  );

  // Contracts without roles have no such events, so they can be left out of the search.
  const withRoles = Object.fromEntries(
    Object.entries(addresses).filter(([name]) => !WITHOUT_ROLES.includes(name)),
  );
  const holders = await readHolders(client, {
    addresses: withRoles,
    fromBlock: expected.firstBlock,
    toBlock: block,
  });
  /** @param {string} contract @param {string} role */
  const holdersOf = (contract, role) =>
    holders.filter((held) => held.contract === contract && held.role === role);

  /** Agreed to come later. @type {[string, string, string][]} */
  const laterRoles = [
    ['CluznCompute', 'OPERATOR_ROLE', 'starts and settles GPU jobs'],
    ['CluznCompute', 'PRICE_ROLE', 'updates GPU prices, which stop new purchases after 24 hours'],
    ['CluznStarter', 'SPONSOR_ROLE', 'grants starter lines'],
    ['CluznRegistry', 'MODERATOR_ROLE', 'blocks a harmful agent'],
    ['CluznBurner', 'KEEPER_ROLE', 'buys CLZN and burns it'],
  ];
  for (const [contract, role, job] of laterRoles) {
    const held = holdersOf(contract, role);
    if (held.length === 0) {
      roles.note(
        'todo',
        `Nobody has ${role} on ${contract}. This wallet ${job}.`,
        `${contract}.grantRole(${ROLES[role]}, the wallet)`,
      );
    }
    for (const { account } of held) roles.note('info', `${label(account)} has ${role} on ${contract}`);
  }

  // ------------------------------------------------------------------ admins
  const admins = section('Admins');
  const wantedHolders = new Set(
    [
      ...wantedRoles.map(([contract, role, holder]) => [contract, role, addresses[holder]]),
      ['CluznGuard', 'GUARDIAN_ROLE', expected.guardian],
    ].map((parts) => parts.join().toLowerCase()),
  );
  for (const contract of Object.keys(withRoles).filter((name) => name !== 'CluznTimelock')) {
    const wanted = contract === 'CluznScore' ? expected.scoreAdmin : expected.admin;
    const held = holdersOf(contract, 'DEFAULT_ADMIN_ROLE');
    const confirmed = await hasRole(contract, 'DEFAULT_ADMIN_ROLE', wanted);
    admins.check(
      confirmed === true && held.length === 1 && same(wanted, held[0].account),
      `${contract}: DEFAULT_ADMIN_ROLE is held by ${held.map(({ account }) => account).join(', ') || 'nobody'}`,
      `Only ${wanted} should hold it. From that wallet: ${held
        .filter(({ account }) => !same(wanted, account))
        .map(({ account }) => `${contract}.revokeRole(${ROLES.DEFAULT_ADMIN_ROLE}, ${account})`)
        .join('; ')}`,
    );
  }
  const later = new Set(laterRoles.map(([contract, role]) => `${contract},${role}`));
  for (const { contract, role, account } of holders) {
    const isKnown =
      role === 'DEFAULT_ADMIN_ROLE' ||
      contract === 'CluznTimelock' ||
      later.has(`${contract},${role}`) ||
      wantedHolders.has([contract, role, account].join().toLowerCase());
    if (!isKnown) admins.note('info', `Not expected: ${label(account)} has ${role} on ${contract}`);
  }
  const delay = await read('CluznTimelock', 'getMinDelay');
  admins.check(
    delay >= 2n * DAY,
    `CluznTimelock waits ${delay === undefined ? 'an unknown time' : `${delay / 3_600n} hours`} before a change`,
    `CluznTimelock.updateDelay(${2n * DAY}), scheduled through the timelock itself`,
  );
  for (const { role, account } of holdersOf('CluznTimelock', 'PROPOSER_ROLE')) {
    admins.note('info', `${label(account)} has ${role} on CluznTimelock`);
  }
  const handedOver = holders.filter(
    ({ contract, role, account }) =>
      contract !== 'CluznTimelock' &&
      role === 'DEFAULT_ADMIN_ROLE' &&
      same(addresses.CluznTimelock, account),
  );
  admins.note(
    'info',
    handedOver.length === 0
      ? 'CluznTimelock is not the admin of any contract yet, so the admin can change things at once'
      : `CluznTimelock is an admin of ${handedOver.map(({ contract }) => contract).join(', ')}`,
  );

  // ------------------------------------------------------------------ limits
  const limits = section('Limits');
  const [cap, maxLine, protocolFee, maxUtilization] = await Promise.all(
    ['depositCap', 'maxLine', 'protocolFeeBps', 'maxUtilizationBps'].map((name) =>
      read('CluznPool', name),
    ),
  );
  const wantedLimits = `CluznPool.setLimits(${protocolFee}, ${maxUtilization}, ${expected.limits.maxLine}, ${expected.limits.depositCap})`;
  limits.check(
    cap === expected.limits.depositCap,
    `Pool deposits stop at ${formatUsdg(cap ?? 0n)}`,
    wantedLimits,
  );
  limits.check(
    maxLine === expected.limits.maxLine,
    `One line is at most ${formatUsdg(maxLine ?? 0n)}`,
    wantedLimits,
  );
  await Promise.all(
    Object.entries(expected.limits.weekly).map(async ([backer, wanted]) => {
      const [weekly, fee, term] = await Promise.all(
        ['epochLimit', 'feeBps', 'term'].map((name) => read(backer, name)),
      );
      limits.check(
        weekly === wanted,
        `${backer} opens at most ${formatUsdg(weekly ?? 0n)} of lines a week`,
        `${backer}.setTerms(${fee}, ${term}, ${wanted})`,
      );
      limits.note('info', `${backer}: fee ${fee} bps, term ${BigInt(term ?? 0) / DAY} days`);
    }),
  );
  limits.note('info', `One seat is ${formatClzn(seatSize ?? 0n)} for a line of ${formatUsdg(seatLine ?? 0n)}, after ${minRepaid} counted loans`);
  limits.note('info', `One starter line is at most ${formatUsdg((await read('CluznStarter', 'maxStarter')) ?? 0n)}`);

  // ------------------------------------------------------------------ ready to use
  const ready = section('Ready to use');
  await Promise.all(
    [...PAUSABLE, 'CluznPriceBook', 'CluznScore'].map(async (name) => {
      const paused = await read(name, 'paused');
      ready.check(paused === false, `${name} is ${paused ? 'paused' : 'running'}`, `${name}.unpause()`);
    }),
  );
  for (const backer of ['CluznStarter', 'CluznSeats', 'CluznCollateral']) {
    const free = await read(backer, 'freeCoverage');
    if (free === 0n) {
      ready.note(
        'todo',
        `${backer} has no free coverage, so it cannot open lines`,
        `usdg.approve(${addresses[backer]}, amount), then ${backer}.fundCoverage(amount)`,
      );
    } else ready.note('info', `${backer} has ${formatUsdg(free ?? 0n)} of free coverage`);
  }
  const gpus = await read('CluznCompute', 'gpuCount');
  if (gpus) ready.note('info', `GPU models: ${gpus}`);
  else ready.note('todo', 'No GPU model has been added', 'CluznCompute.addGpu(name, pricePerHour)');

  const settings = [
    ['CluznPriceBook', 'FeedSet', 'price feed', 'setFeed(token, feed, maxAge, minPrice, maxPrice)'],
    ['CluznCollateral', 'AssetSet', 'collateral token', 'setAsset(token, true, ltvBps, maxCovered)'],
  ];
  for (const [contract, eventName, thing, call] of settings) {
    const events = await client.getContractEvents({
      address: addresses[contract],
      abi: loadAbi(contract),
      eventName,
      fromBlock: expected.firstBlock,
      toBlock: block,
    });
    if (events.length === 0) ready.note('todo', `No ${thing} has been added`, `${contract}.${call}`);
    else ready.note('info', `${contract}: ${events.length} changes to its ${thing}s`);
  }

  return { block, findings: inOrder(findings) };
}
