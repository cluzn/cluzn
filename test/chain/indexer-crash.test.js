// The indexer when it is cut off in the middle of its work.
import { describe, expect, it } from 'vitest';
import { OWNER } from '../db/setup.js';
import { indexerPlace } from './indexer-place.js';
import { usd } from './local.js';

describe.skipIf(!OWNER)('the indexer', { timeout: 90_000 }, () => {
  const { does, setup, dump, isRight, line, ...place } = indexerPlace();

  it('keeps all of a batch or nothing when it is cut off, and goes on without gaps', async () => {
    await line();
    await setup().indexer.poll();
    const before = await dump();
    await does(0, 'CluznPool', 'draw', 1n, usd(20));
    await does(0, 'CluznPool', 'repay', 1n, usd(100));
    // Cut off before every single statement, and after the last one.
    for (let most = 1; ; most += 1) {
      let left = most;
      let isCut = false;
      const database = {
        ...place.db,
        tx: (/** @type {any} */ work) =>
          place.db.tx(async (inside) => {
            const result = await work((/** @type {any} */ ...query) => {
              left -= 1;
              if (left < 0) throw new Error('cut off');
              return /** @type {any} */ (inside)(...query);
            });
            if (left > 0) return result;
            throw new Error('cut off');
          }),
      };
      await setup({ database: /** @type {any} */ (database) })
        .indexer.poll()
        .catch((error) => {
          expect(error.message).toBe('cut off');
          isCut = true;
        });
      if (!isCut) {
        expect(most).toBeGreaterThan(8);
        break;
      }
      expect(await dump()).toEqual(before);
    }
    const all = await isRight(setup());
    expect(all.scores).toHaveLength(1);
    expect(all.repayments).toHaveLength(1);
  });
});
