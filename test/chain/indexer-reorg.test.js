// The indexer when the chain replaces blocks.
import { describe, expect, it } from 'vitest';
import { OWNER } from '../db/setup.js';
import { MOST, indexerPlace } from './indexer-place.js';
import { usd } from './local.js';

describe.skipIf(!OWNER)('the indexer', { timeout: 90_000 }, () => {
  const { does, setup, dump, isRight, line, ...place } = indexerPlace();

  it('goes back when three blocks are replaced, also across a restart', async () => {
    await line();
    const parts = setup();
    await parts.indexer.poll();
    const fork = await place.chain().snapshot();
    await does(0, 'CluznPool', 'draw', 1n, usd(20));
    await does(2, 'CluznRegistry', 'register', 'Gone', '');
    await does(0, 'CluznPool', 'repay', 1n, usd(100));
    await parts.indexer.poll();
    expect((await dump()).agents).toHaveLength(2);

    await place.chain().restore(fork);
    const second = await place.chain().snapshot();
    await does(0, 'CluznPool', 'draw', 1n, usd(7));
    await does(1, 'CluznInvite', 'invite', 1n, usd(5), MOST);
    await place.chain().rpc('hardhat_mine', '0x2');
    await parts.indexer.poll();
    const after = await isRight(parts);
    expect(after.agents).toHaveLength(1);
    expect(after.lines).toMatchObject([{ status: 'drawn', drawn: 7000000 }, { status: 'open' }]);
    expect(after.repayments).toEqual([]);
    expect(after.scores).toEqual([]);

    // The worker was off while it happened: it only knows what is in the database.
    await place.chain().restore(second);
    await does(2, 'CluznRegistry', 'register', 'New', '');
    await place.chain().rpc('hardhat_mine', '0x6');
    const restarted = setup();
    await restarted.indexer.poll();
    const last = await isRight(restarted);
    expect(last.agents).toMatchObject([{ name: 'Atlas' }, { name: 'New' }]);
    expect(last.lines).toMatchObject([{ status: 'open', drawn: 0 }]);
  });
});
