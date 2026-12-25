// Cases that ../run.cjs leaves out: the edges of time, who may do what in the middle of a loan, and rules
// that change while money is already lent.
import { maxUint256 } from 'viem';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DAY, startWorld, usd } from './world.js';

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

const record = async (agent = 1n) => ({
  score: await w.read('CluznScore', 'scoreOf', agent),
  ...(await w.read('CluznScore', 'record', agent)),
});

describe('the end of a loan', () => {
  it('is on time until its last second, and late after it', async () => {
    for (const [extra, late] of [
      [-60, 0],
      [60, 1],
    ]) {
      const before = await w.chain.snapshot();
      const id = await w.line(10);
      await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
      await w.chain.wait(30 * DAY + extra);
      await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
      expect(await record()).toMatchObject({ late, repaid: 1, streak: 1 - late, defaults: 0 });
      await w.chain.restore(before);
    }
  });

  it('can be reached in the days of grace, and nobody can call it a default before they are over', async () => {
    const id = await w.line(10);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
    await w.chain.wait(33 * DAY - 60);
    await w.refuses(w.call('stranger', 'CluznPool', 'markDefault', id), 'NotDueYet');
    await w.chain.wait(120);
    // Even now a repayment wins, as long as nobody was faster.
    const race = await w.chain.snapshot();
    await w.call('stranger', 'CluznPool', 'repay', id, maxUint256);
    expect(await record()).toMatchObject({ defaults: 0, late: 1 });
    await w.chain.restore(race);
    await w.call('stranger', 'CluznPool', 'markDefault', id);
    expect(await record()).toMatchObject({ defaults: 1 });
    expect(await w.read('CluznInvite', 'refundOf', w.who.sponsor)).toBe(0n);
  });
});

describe('the score', () => {
  it('counts no loan that was shorter than a day or smaller than one USDG', async () => {
    const id = await w.line(10);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
    await w.chain.wait(DAY - 60);
    await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(0.9));
    await w.chain.wait(DAY + 60);
    await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
    expect(await record()).toMatchObject({ score: 0n, repaid: 0, streak: 0, volume: 0n });
  });

  it('is written by the pool only', async () => {
    for (const from of [w.who.atlas, w.who.stranger, w.chain.admin]) {
      await w.refuses(
        w.call(from, 'CluznScore', 'recordRepayment', 1n, usd(10), BigInt(DAY), true),
        'AccessControlUnauthorizedAccount',
      );
    }
  });
});

describe('a loan that is running', () => {
  it('keeps its fee, its date and its cover when the terms change', async () => {
    const id = await w.line(10);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
    await w.chain.asAdmin('CluznInvite', 'setTerms', 1_000, 60 * DAY, usd(100));
    expect(await w.read('CluznPool', 'debtOf', id)).toBe(usd(10.2));
    await w.chain.wait(33 * DAY + 60);
    await w.call('stranger', 'CluznPool', 'markDefault', id);
    expect(await w.read('CluznInvite', 'lockedCoverage')).toBe(0n);
  });

  it('can be repaid after the agent was blocked, but not drawn again', async () => {
    const id = await w.line(10);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
    await w.chain.asAdmin('CluznRegistry', 'setBlocked', 1n, true);
    await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
    await w.refuses(w.call('atlas', 'CluznPool', 'draw', id, usd(5)), 'AgentNotAllowed');
    await w.call('sponsor', 'CluznInvite', 'close', id);
  });

  it('stays with the agent when its wallet changes', async () => {
    const id = await w.line(10);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
    await w.call('atlas', 'CluznRegistry', 'proposeWallet', 1n, w.who.stranger);
    await w.call('stranger', 'CluznRegistry', 'acceptWallet', 1n);
    await w.call('atlas', 'CluznPool', 'repay', id, maxUint256);
    await w.refuses(w.call('atlas', 'CluznPool', 'draw', id, usd(5)), 'NotAgentWallet');
    await w.call('stranger', 'CluznPool', 'draw', id, usd(5));
  });

  it('holds the bond of its sponsor, whatever they try', async () => {
    const id = await w.line(10);
    await w.call('atlas', 'CluznPool', 'draw', id, usd(10));
    await w.refuses(w.call('sponsor', 'CluznInvite', 'close', id), 'WrongStatus');
    await w.call('atlas', 'CluznPool', 'repay', id, usd(10.199999));
    await w.refuses(w.call('sponsor', 'CluznInvite', 'close', id), 'WrongStatus');
    await w.refuses(w.call('sponsor', 'CluznInvite', 'claimRefund'), 'BadValue');
  });

  it('never leaves lenders with less, and they leave with what is not lent', async () => {
    const before = await w.read('CluznPool', 'totalAssets');
    const ids = [await w.line(25), await w.line(25, { agent: 2n })];
    await w.call('atlas', 'CluznPool', 'draw', ids[0], usd(25));
    await w.call('beta', 'CluznPool', 'draw', ids[1], usd(25));
    expect(await w.read('CluznPool', 'maxWithdraw', w.who.lender)).toBe(usd(450));
    await w.refuses(
      w.call('lender', 'CluznPool', 'withdraw', usd(451), w.who.lender, w.who.lender),
      'ERC4626ExceededMaxWithdraw',
    );
    await w.chain.wait(33 * DAY + 60);
    for (const id of ids) await w.call('stranger', 'CluznPool', 'markDefault', id);
    await w.chain.wait(3 * DAY);
    expect(await w.read('CluznPool', 'totalAssets')).toBeGreaterThan(before);
    expect(await w.read('CluznPool', 'totalPrincipal')).toBe(0n);
  });

  it('is not possible above the share that may be lent', async () => {
    await w.call('lender', 'CluznPool', 'withdraw', usd(490), w.who.lender, w.who.lender);
    const id = await w.line(10);
    await w.refuses(w.call('atlas', 'CluznPool', 'draw', id, usd(8.6)), 'NotEnoughLiquidity');
    await w.call('atlas', 'CluznPool', 'draw', id, usd(8.5));
  });
});

describe('prepaid minutes', () => {
  const SPEC = `0x${'5e'.repeat(32)}`;
  const buy = async (minutes = 60) => {
    await w.chain.asAdmin('CluznCompute', 'addGpu', 'RTX 4090', usd(0.6));
    await w.chain.asAdmin(
      'CluznCompute',
      'grantRole',
      await w.read('CluznCompute', 'OPERATOR_ROLE'),
      w.who.stranger,
    );
    await w.call('beta', 'CluznCompute', 'buy', 1n, minutes, 30n, maxUint256);
  };

  it('keep their price when the price changes', async () => {
    await buy();
    await w.chain.asAdmin('CluznCompute', 'setPrice', 1n, usd(0.7), true);
    await w.call('beta', 'CluznCompute', 'requestJob', 1n, 60, SPEC);
    await w.call('stranger', 'CluznCompute', 'startJob', 1n);
    await w.chain.wait(3_600);
    await w.call('stranger', 'CluznCompute', 'settleJob', 1n, 60);
    expect(await w.read('CluznCompute', 'revenue')).toBe(usd(0.6));
    expect(await w.read('CluznCompute', 'escrow')).toBe(0n);
  });

  it('never cost more in many small jobs than in one', async () => {
    await buy(61);
    const { paid } = await w.read('CluznCompute', 'order', 1n);
    for (let i = 1n; i <= 5n; i += 1n) {
      await w.call('beta', 'CluznCompute', 'requestJob', 1n, 7, SPEC);
      await w.call('stranger', 'CluznCompute', 'startJob', i);
      await w.chain.wait(420);
      await w.call('stranger', 'CluznCompute', 'settleJob', i, 7);
      expect(await w.read('CluznCompute', 'revenue')).toBe((paid * 7n * i) / 61n);
    }
    expect(await w.usdg('stranger')).toBe(usd(2_000));
  });

  it('go back to the buyer when they ran out, whoever asks', async () => {
    await buy();
    await w.refuses(w.call('stranger', 'CluznCompute', 'refund', 1n), 'NotBuyer');
    await w.chain.wait(30 * DAY + 60);
    await w.refuses(w.call('beta', 'CluznCompute', 'requestJob', 1n, 5, SPEC), 'OrderExpired');
    const [buyer, stranger] = [await w.usdg('beta'), await w.usdg('stranger')];
    await w.call('stranger', 'CluznCompute', 'refund', 1n);
    expect((await w.usdg('beta')) - buyer).toBe(usd(0.588));
    expect(await w.usdg('stranger')).toBe(stranger);
    await w.refuses(w.call('beta', 'CluznCompute', 'refund', 1n), 'OrderClosed');
  });

  it('are charged once', async () => {
    await buy();
    await w.call('beta', 'CluznCompute', 'requestJob', 1n, 30, SPEC);
    await w.call('stranger', 'CluznCompute', 'startJob', 1n);
    await w.chain.wait(1_800);
    await w.call('stranger', 'CluznCompute', 'settleJob', 1n, 30);
    await w.refuses(w.call('stranger', 'CluznCompute', 'settleJob', 1n, 30), 'WrongJobStatus');
    await w.refuses(w.call('beta', 'CluznCompute', 'cancelJob', 1n), 'WrongJobStatus');
    await w.refuses(w.call('stranger', 'CluznCompute', 'startJob', 1n), 'WrongJobStatus');
  });
});
