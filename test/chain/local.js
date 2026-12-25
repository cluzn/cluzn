// Robinhood Chain in the memory of a test, with our contracts at their real addresses. The site can be
// tested as it is built, and nothing here can reach the real chain: there is no RPC address in this file,
// and accounts are impersonated. Only the example agent signs, with a key made for that one test.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeDeployData,
  erc20Abi,
  maxUint256,
  numberToHex,
  pad,
  parseEther,
  stringToHex,
} from 'viem';
import { robinhood } from 'viem/chains';
import { listAddresses } from '../../src/config/addresses.js';
import { findDeployment } from '../../src/config/deployment.js';
import { ROLES } from '../../scripts/contracts/roles.js';

const require = createRequire(import.meta.url);
const ROOT = join(import.meta.dirname, '../..');
const ARTIFACTS = join(ROOT, 'test/contracts/artifacts.json');
const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const DAY = 86_400;

/** @typedef {`0x${string}`} Hex */

const deployment = /** @type {import('../../src/config/deployment.js').Deployment} */ (
  findDeployment(robinhood.id)
);
export const addresses = /** @type {Record<string, Hex>} */ (
  Object.fromEntries(listAddresses(robinhood.id).map(({ name, address }) => [name, address]))
);

/** 5 becomes 5.000000 USDG in base units. @param {number} amount */
export const usd = (amount) => BigInt(Math.round(amount * 1e6));

function readArtifacts() {
  if (!existsSync(ARTIFACTS)) {
    execFileSync(process.execPath, ['test/contracts/compile.cjs'], { cwd: ROOT, stdio: 'ignore' });
  }
  return JSON.parse(readFileSync(ARTIFACTS, 'utf8'));
}

/** A text of up to 31 letters, the way Solidity stores it. @param {string} text */
const shortText = (text) =>
  /** @type {Hex} */ (
    `${pad(stringToHex(text), { dir: 'right', size: 31 })}${(text.length * 2).toString(16).padStart(2, '0')}`
  );

export async function startLocalChain() {
  process.env.HARDHAT_CONFIG = join(import.meta.dirname, 'hardhat.config.cjs');
  const { network } = require('hardhat');
  const { multicall3Bytecode } =
    await import('./../../node_modules/viem/_esm/constants/contracts.js');
  /** @type {{ provider: { request: (call: { method: string, params?: any }) => Promise<any> } }} */
  const { provider } = /** @type {any} */ (network);
  /** @param {string} method @param {...any} params */
  const rpc = (method, ...params) => provider.request({ method, params });
  // A refusal of a contract is an answer. Asking again would only take time.
  const transport = custom(provider, { retryCount: 0 });
  const client = createPublicClient({ chain: robinhood, transport, pollingInterval: 20 });
  const wallet = createWalletClient({ chain: robinhood, transport });
  const artifacts = readArtifacts();

  /** Gives an address ETH and lets the test send from it. @param {Hex} address */
  const actAs = async (address) => {
    await rpc('hardhat_impersonateAccount', address);
    await rpc('hardhat_setBalance', address, numberToHex(parseEther('1.5')));
    return address;
  };
  /**
   * @param {Hex} account
   * @param {string} name of an entry in artifacts.json
   * @param {Hex} address
   * @param {string} functionName
   * @param {unknown[]} [args]
   */
  const send = async (account, name, address, functionName, args = []) => {
    const { request } = await client.simulateContract({
      account,
      address,
      abi: artifacts[name].abi,
      functionName,
      args,
    });
    const receipt = await client.waitForTransactionReceipt({
      hash: await wallet.writeContract(request),
    });
    if (receipt.status !== 'success') throw new Error(`${name}.${functionName} did not work`);
    return receipt;
  };

  const { admin, scoreAdmin, guardian, treasury, limits } = deployment;
  for (const address of new Set([admin, scoreAdmin, guardian, treasury])) await actAs(address);

  /** @param {string} name @param {unknown[]} [args] */
  const create = async (name, args = []) => {
    const { abi, bytecode } = artifacts[name];
    const hash = await wallet.sendTransaction({
      account: admin,
      data: encodeDeployData({ abi, bytecode, args }),
    });
    const { contractAddress } = await client.waitForTransactionReceipt({ hash });
    return { hash, address: /** @type {Hex} */ (contractAddress) };
  };

  /**
   * Creates a contract somewhere, then copies its code and everything its constructor stored to the
   * address it has on the real chain.
   *
   * @param {string} name
   * @param {unknown[]} [args]
   * @param {Hex} [target]
   */
  const place = async (name, args = [], target = addresses[name]) => {
    const { hash, address } = await create(name, args);
    const code = await client.getCode({ address });
    const { structLogs } = await rpc('debug_traceTransaction', hash, {
      disableMemory: true,
      disableStorage: true,
    });
    await rpc('hardhat_setCode', target, code);
    for (const { op, depth, stack } of structLogs) {
      if (op !== 'SSTORE' || depth !== 1) continue;
      const word = (/** @type {string} */ value) => pad(`0x${value.replace(/^0x/, '')}`);
      const slot = numberToHex(BigInt(word(stack.at(-1))));
      await rpc('hardhat_setStorageAt', target, slot, word(stack.at(-2)));
    }
  };

  const a = addresses;
  // USDG first: the pool asks it for its decimals while it is created.
  await place('TestUSDG', [], a.usdg);
  await rpc('hardhat_setStorageAt', a.usdg, '0x3', shortText('Global Dollar'));
  await rpc('hardhat_setStorageAt', a.usdg, '0x4', shortText('USDG'));
  await place('CluznToken', [treasury]);
  await place('CluznRegistry', [admin]);
  await place('CluznScore', [scoreAdmin]);
  await place('CluznPool', [admin, a.usdg, a.CluznRegistry, a.CluznScore, limits.depositCap]);
  await place('CluznRouter', [admin, a.usdg]);
  const backer = [admin, a.usdg, a.CluznPool, a.CluznRegistry];
  const { weekly } = limits;
  await place('CluznStarter', [...backer, a.CluznScore, weekly.CluznStarter]);
  await place('CluznInvite', [...backer, weekly.CluznInvite]);
  await place('CluznSeats', [
    ...backer,
    a.CluznScore,
    a.CluznToken,
    treasury,
    parseEther('1000000'),
    weekly.CluznSeats,
  ]);
  await place('CluznPriceBook', [admin]);
  await place('CluznCollateral', [...backer, a.CluznPriceBook, treasury, weekly.CluznCollateral]);
  await place('CluznCompute', [admin, a.usdg, a.CluznRouter]);
  await place('CluznStaking', [admin, a.CluznToken, a.usdg]);
  await place('CluznBurner', [admin, a.usdg, a.CluznToken]);
  await place('CluznGuard', [admin, guardian]);
  await place('CluznTimelock', [2 * DAY, [admin], [admin]]);
  await place('CluznLens', [
    a.CluznRegistry,
    a.CluznScore,
    a.CluznPool,
    a.CluznCompute,
    a.CluznStaking,
  ]);
  const helper = await wallet.sendTransaction({ account: admin, data: multicall3Bytecode });
  const { contractAddress } = await client.waitForTransactionReceipt({ hash: helper });
  await rpc(
    'hardhat_setCode',
    MULTICALL,
    await client.getCode({ address: /** @type {Hex} */ (contractAddress) }),
  );

  // Events are only looked for from this block on.
  const now = await client.getBlockNumber();
  await rpc('hardhat_mine', numberToHex(deployment.firstBlock - now));

  /** @param {string} name @param {string} functionName @param {...unknown} args */
  const asAdmin = (name, functionName, ...args) =>
    send(name === 'CluznScore' ? scoreAdmin : admin, name, a[name], functionName, args);
  const backers = ['CluznStarter', 'CluznInvite', 'CluznSeats', 'CluznCollateral'];
  const pausable = [
    'CluznRegistry',
    'CluznPool',
    ...backers,
    'CluznCompute',
    'CluznStaking',
    'CluznRouter',
    'CluznBurner',
  ];
  await asAdmin('CluznScore', 'grantRole', ROLES.POOL_ROLE, a.CluznPool);
  for (const name of backers) await asAdmin('CluznPool', 'grantRole', ROLES.BACKER_ROLE, a[name]);
  await asAdmin('CluznPool', 'setRouter', a.CluznRouter);
  await asAdmin('CluznPool', 'setLimits', 2_500, 8_500, limits.maxLine, limits.depositCap);
  await asAdmin('CluznRouter', 'setTargets', a.CluznStaking, a.CluznBurner, treasury);
  await asAdmin('CluznStaking', 'grantRole', ROLES.REWARDER_ROLE, a.CluznRouter);
  await asAdmin('CluznStarter', 'grantRole', ROLES.SPONSOR_ROLE, admin);
  await asAdmin('CluznCompute', 'grantRole', ROLES.PRICE_ROLE, admin);
  await asAdmin('CluznRegistry', 'grantRole', ROLES.MODERATOR_ROLE, admin);
  await asAdmin('CluznBurner', 'grantRole', ROLES.KEEPER_ROLE, admin);
  for (const name of pausable) await asAdmin(name, 'grantRole', ROLES.PAUSER_ROLE, a.CluznGuard);
  await asAdmin(
    'CluznGuard',
    'setTargets',
    pausable.map((name) => a[name]),
  );

  const chain = {
    rpc,
    client,
    wallet,
    provider,
    addresses,
    artifacts,
    ...deployment,
    actAs,
    send,
    asAdmin,

    /** Lets the clock of the chain run ahead. @param {number} seconds */
    async wait(seconds) {
      await rpc('evm_increaseTime', seconds);
      await rpc('evm_mine');
    },
    /** @param {Hex} to @param {number} amount in whole USDG */
    async giveUsdg(to, amount) {
      await send(admin, 'TestUSDG', a.usdg, 'mint', [to, usd(amount)]);
    },
    /** @param {Hex} to @param {number} amount in whole CLZN */
    async giveClzn(to, amount) {
      await send(treasury, 'CluznToken', a.CluznToken, 'transfer', [
        to,
        parseEther(String(amount)),
      ]);
    },
    /** @param {Hex} token @param {Hex} account */
    balance: (token, account) =>
      client.readContract({
        address: token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
      }),
    /** Stops everything that can be stopped, as the guardian would. */
    pauseAll: () => send(guardian, 'CluznGuard', a.CluznGuard, 'pauseAll'),

    /** What is still missing on the real chain: coverage in three contracts, and a token to lock. */
    async furnish() {
      await chain.giveUsdg(admin, 3_000);
      for (const name of ['CluznStarter', 'CluznSeats', 'CluznCollateral']) {
        await send(admin, 'TestUSDG', a.usdg, 'approve', [a[name], maxUint256]);
        await asAdmin(name, 'fundCoverage', usd(500));
      }
      const stock = (await create('TestStock')).address;
      const feed = (await create('TestFeed')).address;
      await asAdmin('CluznPriceBook', 'setFeed', stock, feed, 2 * DAY, 10n ** 8n, 10n ** 12n);
      await asAdmin('CluznCollateral', 'setAsset', stock, true, 5_000, usd(500));
      return {
        stock,
        feed,
        /** @param {number} price in whole USD */
        setPrice: (price) => send(admin, 'TestFeed', feed, 'set', [BigInt(price) * 10n ** 8n]),
        /** Ten tokens. @param {Hex} account */
        giveStock: (account) => send(account, 'TestStock', stock, 'faucet'),
      };
    },
    snapshot: () => rpc('evm_snapshot'),
    /** @param {string} id */
    restore: (id) => rpc('evm_revert', id),
  };
  return chain;
}
/** @typedef {Awaited<ReturnType<typeof startLocalChain>>} LocalChain */
