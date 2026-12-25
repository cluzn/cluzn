// The seven functions against the real contracts on a chain in memory.
import { createPublicClient, custom } from 'viem';
import { robinhood } from 'viem/chains';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLocalChain, usd } from './local.js';

const NAMES = /** @type {const} */ (['lender', 'owner', 'sponsor', 'stranger']);
/** @type {import('./local.js').LocalChain} */
let chain;
/** @type {Record<typeof NAMES[number], `0x${string}`>} */
let who;
/** @type {import('viem').PublicClient} */
let client;
/** @type {typeof import('../../server/tools/index.js')} */
let tools;
/** @type {typeof import('../../server/tools/shared.js')} */
let shared;
/** @type {typeof import('../../src/chain/writes.js')} */
let writes;
/** @type {string} */
let clean;

beforeAll(async () => {
  vi.stubEnv('VITE_CHAIN', 'mainnet');
  vi.resetModules();
  chain = await startLocalChain();
  tools = await import('../../server/tools/index.js');
  shared = await import('../../server/tools/shared.js');
  writes = await import('../../src/chain/writes.js');
  client = /** @type {any} */ (
    createPublicClient({
      chain: robinhood,
      transport: custom(chain.provider, { retryCount: 0 }),
      batch: { multicall: { batchSize: 32_768, wait: 4 } },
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
});
afterEach(() => chain.restore(clean));

/** The database of these tests knows one loan and nothing else. @param {any} strings */
const sql = async (strings) =>
  strings.join('').includes("'LoanCleared', 'Defaulted'")
    ? [
        {
          name: 'LoanCleared',
          tx_hash: '0x1',
          block_time: new Date('2026-12-01T10:00:00Z'),
          line_id: '1',
          amount: '5000000',
          on_time: true,
          counted: true,
          total: 1,
        },
      ]
    : [];

/** @param {string} name @param {object} [input] @param {`0x${string}` | null} [account] */
async function call(name, input = {}, account = null) {
  const tool = tools.findTool(name);
  if (!tool) throw new Error(`No function ${name}`);
  const context = shared.createContext(
    { db: /** @type {any} */ ({ sql }), chain: robinhood, client, deployed: true },
    account,
  );
  const result = await tools.runTool(tool, input, context);
  // Every result keeps what its shape promises, and can be said in words.
  if (result.ok) {
    tool.outputSchema.parse(result);
    expect(tool.brief(result).length).toBeGreaterThan(5);
    expect(tool.did(result)).not.toBe('');
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(tools.MOST_BYTES);
  }
  return result;
}
/** Sends the steps of the app. @param {`0x${string}`} account @param {import('../../src/wallet/tx.js').Step[]} steps */
async function does(account, steps) {
  for (const { prepare, write } of steps) {
    const context = /** @type {any} */ ({ account, reader: client });
    const prepared = await prepare?.(context);
    if (typeof prepared === 'symbol') continue;
    await chain.wallet.writeContract(
      /** @type {any} */ ({ ...write(prepared, context), account, chain: robinhood }),
    );
  }
}
async function agentWithLine() {
  await does(who.lender, writes.lend(usd(500)));
  await does(who.owner, writes.register('Atlas <b>', ''));
  await does(who.sponsor, writes.invite(1n, usd(20), usd(20.4)));
}

describe('the functions', { timeout: 30_000 }, () => {
  it('read the pool at one block', async () => {
    await does(who.lender, writes.lend(usd(250.5)));
    const result = await call('cluzn_protocol_status');
    expect(result).toMatchObject({
      pool: { deposited: '250.50 USDG', lentOut: '0.00 USDG', utilisation: '0%' },
      lines: 0,
      agents: 0,
      paused: [],
      audited: false,
    });
    expect(result.source[0].block).toBe(String(await client.getBlockNumber()));
  });

  it('give the record of an agent, and say plainly when there is none', async () => {
    expect(await call('cluzn_agent_record', { agentId: '1' })).toEqual({
      ok: false,
      code: 'not_found',
      message: 'There is no agent with number 1.',
    });
    await agentWithLine();
    const { agent, lines, loans, scoring } = await call('cluzn_agent_record', { agentId: 1 });
    expect(agent).toMatchObject({ id: '1', agentName: 'Atlas b', score: 0, active: true });
    expect(lines).toEqual([
      expect.objectContaining({ id: '1', limit: '20.00 USDG', debt: '0.00 USDG', due: null }),
    ]);
    expect(loans).toEqual([
      {
        line: '1',
        outcome: 'on_time',
        amount: '5.00 USDG',
        counted: true,
        ended: '2026-12-01T10:00:00.000Z',
      },
    ]);
    expect(scoring).toHaveLength(5);
  });

  it('compare the four ways, with every reason', async () => {
    await agentWithLine();
    const result = await call('cluzn_quote_line', { amount: '5', agentId: '1' });
    expect(result).toMatchObject({ fee: '0.10 USDG', repay: '5.10 USDG', days: 30 });
    expect(result.ways.map(({ way, available }) => [way, available])).toEqual([
      ['Invite', true],
      ['Starter', false],
      ['Collateral', false],
      ['Seat', false],
    ]);
    const starter = result.ways[1].reasons.filter(({ passed }) => !passed);
    expect(starter).toEqual([expect.objectContaining({ value: '0.00 USDG', needed: '5.10 USDG' })]);
    expect((await call('cluzn_quote_line', { amount: '0' })).code).toBe('invalid_input');
    expect((await call('cluzn_quote_line', { amount: '-5' })).code).toBe('invalid_input');
  });

  it('say that no GPU is for sale', async () => {
    expect((await call('cluzn_gpu_prices')).models).toEqual([]);
    expect((await call('cluzn_gpu_quote', { model: 'H100', hours: 2 })).code).toBe('not_available');
  });

  it('prepare a transaction that does what it says when a wallet sends it', async () => {
    const asked = { action: 'register', name: 'Nova' };
    const made = await call('cluzn_prepare_transaction', asked, who.stranger);
    expect(made).toMatchObject({
      title: 'Register agent',
      approvals: [],
      simulation: { state: 'works', reason: null },
      signed: false,
    });
    const { to, data, value, chainId } = made.transaction;
    expect(chainId).toBe(robinhood.id);
    const before = await client.getBlockNumber();
    // Nothing was sent by preparing it.
    expect((await call('cluzn_protocol_status')).agents).toBe(0);
    await chain.wallet.sendTransaction(
      /** @type {any} */ ({
        account: who.stranger,
        to,
        data,
        value: BigInt(value),
        chain: robinhood,
      }),
    );
    expect(await client.getBlockNumber()).toBe(before + 1n);
    expect((await call('cluzn_protocol_status')).agents).toBe(1);
  });

  it('name the approval that comes first, and what would fail', async () => {
    const lend = await call(
      'cluzn_prepare_transaction',
      { action: 'lend', amount: '50' },
      who.lender,
    );
    expect(lend.approvals).toEqual([
      expect.objectContaining({ what: 'Allow 50.00 USDG', needed: true }),
    ]);
    expect(lend.simulation.state).toBe('not_run');
    const poor = await call(
      'cluzn_prepare_transaction',
      { action: 'lend', amount: '900000' },
      who.lender,
    );
    expect(poor.simulation).toEqual({
      state: 'refused',
      reason: 'There are not enough tokens in the wallet.',
    });
    expect((await call('cluzn_prepare_transaction', { action: 'lend', amount: '5' })).code).toBe(
      'needs_wallet',
    );
    await agentWithLine();
    // Only the agent may draw from its line.
    const draw = { action: 'draw', lineId: '1', amount: '5' };
    const foreign = await call('cluzn_prepare_transaction', draw, who.stranger);
    expect(foreign.simulation.state).toBe('refused');
    const own = await call('cluzn_prepare_transaction', draw, who.owner);
    expect(own.simulation.state).toBe('works');
  });
});
