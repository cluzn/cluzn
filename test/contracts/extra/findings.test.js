// What a review found in the contracts and what is not decided yet. The contracts are finished and nobody
// changed them for this. Each test says how it should be, and fails today, which is what `it.fails` checks.
// Remove `.fails` to see the numbers. docs/SECURITY.md explains each one.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { encodeDeployData, maxUint256, parseEther } from 'viem';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DAY, startWorld, usd } from './world.js';

const require = createRequire(import.meta.url);

/** @type {import('./world.js').World} */
let w;
/** @type {string} */
let clean;
beforeAll(async () => {
  w = await startWorld();
}, 120_000);
beforeEach(async () => {
  clean = await w.chain.snapshot();
});
afterEach(() => w.chain.restore(clean));

const score = () => w.read('CluznScore', 'scoreOf', 1n);

/** Atlas backs Atlas: many lines, all drawn at once, all repaid a day later. @param {number} lines */
async function backYourself(lines) {
  const before = await w.usdg('atlas');
  const ids = [];
  for (let i = 0; i < lines; i += 1) ids.push(await w.line(1, { from: 'atlas' }));
  for (const id of ids) await w.call('atlas', 'CluznPool', 'draw', id, usd(1));
  await w.chain.wait(DAY + 60);
  for (const id of ids) await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
  for (const id of ids) await w.call('atlas', 'CluznInvite', 'close', id);
  return before - (await w.usdg('atlas'));
}

describe('finding 1: a score can be bought', () => {
  it('costs 40 cents and one day today', async () => {
    expect(await backYourself(20)).toBe(usd(0.4));
    expect(await score()).toBe(720n);
  }, 60_000);

  it.fails(
    'should need time and other people to become high',
    async () => {
      await backYourself(20);
      expect(await score()).toBeLessThan(200n);
    },
    60_000,
  );

  it.fails('should not open the way to a seat within a day', async () => {
    await backYourself(3);
    const [repaid, needed] = [
      await w.read('CluznScore', 'repaidLoans', 1n),
      await w.read('CluznSeats', 'minRepaid'),
    ];
    expect(repaid).toBeLessThan(needed);
  });

  it.fails('should not count dollars that were given back in the same minute', async () => {
    const id = await w.line(25, { from: 'atlas' });
    await w.call('atlas', 'CluznPool', 'draw', id, usd(25));
    await w.call('atlas', 'CluznPool', 'repay', id, usd(25.499999));
    await w.chain.wait(DAY + 60);
    await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
    const { volume } = await w.read('CluznScore', 'record', 1n);
    expect(volume).toBeLessThan(usd(25));
  });
});

describe('finding 2: a token that can block people', () => {
  /** A default of somebody who was blocked in the meantime. @returns the last step */
  async function blockedDefault() {
    const { chain, a } = w;
    const solc = require('solc');
    const read = (/** @type {string} */ path) => ({ contents: readFileSync(path, 'utf8') });
    const output = JSON.parse(
      solc.compile(
        JSON.stringify({
          language: 'Solidity',
          sources: {
            'BlockingToken.sol': {
              content: read(`${import.meta.dirname}/BlockingToken.sol`).contents,
            },
          },
          settings: {
            evmVersion: 'cancun',
            outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
          },
        }),
        { import: (/** @type {string} */ path) => read(`node_modules/${path.replace('@5.4.0', '')}`) },
      ),
    );
    const { abi, evm } = output.contracts['BlockingToken.sol'].BlockingToken;
    chain.artifacts.BlockingToken = { abi };
    const { setPrice, feed } = await chain.furnish();
    const { contractAddress: token } = await chain.client.waitForTransactionReceipt({
      hash: await chain.wallet.sendTransaction({
        account: chain.admin,
        data: encodeDeployData({ abi, bytecode: `0x${evm.bytecode.object}` }),
      }),
    });
    if (!token) throw new Error('The token was not created');
    const onToken = (/** @type {string} */ name, /** @type {unknown[]} */ ...args) =>
      chain.send(w.who.atlas, 'BlockingToken', token, name, args);
    await chain.asAdmin('CluznPriceBook', 'setFeed', token, feed, 2 * DAY, 10n ** 8n, 10n ** 12n);
    await chain.asAdmin('CluznCollateral', 'setAsset', token, true, 5_000, usd(500));
    await setPrice(200);
    await onToken('mint', w.who.atlas, parseEther('1'));
    await onToken('approve', a.CluznCollateral, maxUint256);
    await w.call('atlas', 'CluznCollateral', 'open', 1n, token, parseEther('1'), usd(25));
    const id = await w.read('CluznPool', 'lineCount');
    await w.call('atlas', 'CluznPool', 'draw', id, usd(25));
    await chain.wait(33 * DAY + 60);
    await w.call('stranger', 'CluznPool', 'markDefault', id);
    await setPrice(200);
    await onToken('setBlocked', w.who.atlas, true);
    return () => w.call('stranger', 'CluznCollateral', 'settle', id);
  }

  it('stops the end of a default today', async () => {
    const settle = await blockedDefault();
    await w.refuses(settle(), 'blocked');
  }, 30_000);

  it.fails(
    'should not keep the treasury from its part of a default',
    async () => {
      const settle = await blockedDefault();
      await settle();
    },
    30_000,
  );
});

describe('finding 3: one person can use up the week', () => {
  it('leaves nothing for others today, and costs nothing', async () => {
    const before = await w.usdg('stranger');
    const ids = [];
    for (let i = 0; i < 4; i += 1) ids.push(await w.line(25, { from: 'stranger' }));
    await w.refuses(w.line(10), 'EpochLimitReached');
    for (const id of ids) await w.call('stranger', 'CluznInvite', 'close', id);
    expect(await w.usdg('stranger')).toBe(before);
  });

  it.fails('should leave something of the weekly limit for other sponsors', async () => {
    for (let i = 0; i < 4; i += 1) await w.line(25, { from: 'stranger' });
    await w.line(10);
  });
});
