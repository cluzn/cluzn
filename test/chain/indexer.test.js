// What the indexer writes has to be what the contracts say.
import { robinhood } from 'viem/chains';
import { describe, expect, it } from 'vitest';
import { createChainReader } from '../../server/chain.js';
import { OWNER } from '../db/setup.js';
import { MOST, indexerPlace } from './indexer-place.js';
import { usd } from './local.js';

const DAY = 86_400;
const SPEC = `0x${'5e'.repeat(32)}`;

describe.skipIf(!OWNER)('the indexer', { timeout: 60_000 }, () => {
  const { does, setup, dump, isRight, line, ...place } = indexerPlace();

  it('writes down what the contracts say, from a name with a zero in it to a default', async () => {
    await line();
    await does(2, 'CluznRegistry', 'register', 'Zero\0name', 'ipfs://x\0');
    await does(
      0,
      'CluznRegistry',
      'setProfile',
      1n,
      'Atlas Forecasts',
      'https://example.com/a',
      true,
    );
    await place.chain().asAdmin('CluznRegistry', 'setBlocked', 2n, true);
    await does(1, 'CluznInvite', 'invite', 1n, usd(5), MOST);
    await does(0, 'CluznPool', 'draw', 1n, usd(20));
    await does(0, 'CluznPool', 'repay', 1n, usd(0.3));
    await place.chain().wait(2 * DAY);
    await does(2, 'CluznPool', 'repay', 1n, usd(5));
    await does(0, 'CluznPool', 'repay', 1n, usd(100));
    await does(0, 'CluznPool', 'draw', 1n, usd(4));
    await place.chain().wait(31 * DAY);
    await does(0, 'CluznPool', 'repay', 1n, usd(100));
    await does(0, 'CluznPool', 'draw', 1n, usd(3));
    await place.chain().wait(34 * DAY);
    await does(2, 'CluznPool', 'markDefault', 1n);
    await does(1, 'CluznInvite', 'close', 2n);

    await place.chain().asAdmin('CluznCompute', 'addGpu', 'RTX 4090', 500_000n);
    await place.chain().asAdmin('CluznCompute', 'setPrice', 1n, 500_000n, true);
    await does(1, 'CluznCompute', 'buy', 1n, 600, 30, MOST);
    await does(1, 'CluznCompute', 'requestJob', 1n, 120, SPEC);
    await does(1, 'CluznCompute', 'requestJob', 1n, 60, SPEC);
    await does(2, 'CluznCompute', 'startJob', 1n);
    await place.chain().wait(3_000);
    await does(2, 'CluznCompute', 'settleJob', 1n, 45);
    await does(1, 'CluznCompute', 'cancelJob', 2n);
    await does(1, 'CluznCompute', 'refund', 1n);
    await place.chain().wait(DAY);
    await place.chain().asAdmin('CluznCompute', 'setPrice', 1n, 550_000n, false);

    const parts = setup({ database: place.real() });
    await parts.indexer.poll();
    const all = await isRight(parts);

    expect(all.agents).toMatchObject([
      { name: 'Atlas Forecasts', metadata_uri: 'https://example.com/a', blocked: false },
      { name: 'Zero\uFFFDname', metadata_uri: 'ipfs://x\uFFFD', blocked: true },
    ]);
    expect(all.lines).toMatchObject([
      { kind: 'invite', status: 'defaulted', principal: 0, fee: 0, drawn: 3000000 },
      { kind: 'invite', status: 'closed', limit_amount: 5000000 },
    ]);
    expect(
      all.repayments
        .map((/** @type {any} */ { remaining }) => remaining)
        .sort((/** @type {number} */ a, /** @type {number} */ b) => a - b),
    ).toEqual([0, 0, 15_100_000, 20_100_000]);
    expect(all.scores).toMatchObject([{ repaid: 2, late: 1, defaults: 1, volume: 24000000 }]);
    // The price was confirmed once without a change, and that is no new price.
    expect(all.gpu_price_history).toMatchObject([
      { price_per_hour: 500000 },
      { price_per_hour: 550000 },
    ]);
    expect(all.compute_orders).toMatchObject([
      { status: 'closed', minutes_used: 45, minutes_in_jobs: 0, paid: 5000000, released: 5000000 },
    ]);
    expect(all.compute_jobs).toMatchObject([
      { status: 'settled', minutes_used: 45, spec_hash: SPEC },
      { status: 'cancelled', minutes_used: 0 },
    ]);

    // One row for the day, however often it looks.
    await parts.indexer.poll();
    const { rows } = await place.owner().query('SELECT * FROM pool_daily');
    const { totalAssets } = await createChainReader({
      chain: robinhood,
      urls: [],
      client: parts.client,
    })
      .pool()
      .then((pool) => /** @type {any} */ (pool));
    expect(rows).toHaveLength(1);
    expect(rows[0].total_assets).toBe(String(totalAssets));
  });

  it('counts an event once, however often the node sends it', async () => {
    await line();
    await does(0, 'CluznPool', 'draw', 1n, usd(20));
    await does(0, 'CluznPool', 'repay', 1n, usd(1));
    const parts = setup({
      node: async ({ method }, answer) => {
        const result = await answer();
        return method === 'eth_getLogs' ? [...result, ...result] : result;
      },
    });
    await parts.indexer.poll();
    const all = await isRight(parts);
    expect(all.repayments).toHaveLength(1);

    // The same blocks once more, as after a checkpoint that is older than the events.
    await place
      .owner()
      .query('UPDATE indexer_state SET last_block = $1, last_block_hash = $2', [
        String(place.chain().firstBlock),
        (await parts.source.block(place.chain().firstBlock)).hash,
      ]);
    await setup().indexer.poll();
    expect(await dump()).toEqual(all);
  });

  it('asks for fewer blocks when the node refuses many', async () => {
    await line();
    await place.chain().rpc('hardhat_mine', '0x10');
    await does(0, 'CluznPool', 'draw', 1n, usd(20));
    /** @type {number[]} */
    const asked = [];
    const parts = setup({
      node: ({ method, params }, answer) => {
        if (method === 'eth_getLogs') {
          const blocks = Number(params[0].toBlock) - Number(params[0].fromBlock) + 1;
          asked.push(blocks);
          if (blocks > 5) {
            throw Object.assign(new Error('only 5 blocks are allowed'), { code: -32602 });
          }
        }
        return answer();
      },
    });
    await parts.indexer.poll();
    expect(Math.max(...asked)).toBeGreaterThan(20);
    expect(asked.filter((blocks) => blocks > 5).length).toBeLessThan(6);
    await isRight(parts);
  });
});
