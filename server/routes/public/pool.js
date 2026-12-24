import { z } from 'zod';
import { poolHistory } from '../../repo/pool.js';

export const historyQuery = z.strictObject({
  days: z.coerce.number().int().min(1).max(365).default(90),
});

/** @param {import('../../create-app.js').Services} services */
export const pool =
  ({ reader, deployed }) =>
  async () => ({ deployed, pool: deployed ? await reader.pool() : null });

/** @param {import('../../create-app.js').Services} services */
export const history =
  ({ db, deployed }) =>
  async (/** @type {{ query: { days: number } }} */ { query }) => ({
    deployed,
    days: (await poolHistory(db.sql, query.days)).map((row) => ({
      day: row.day,
      totalAssets: row.total_assets,
      principal: row.principal,
      utilizationBps: row.utilization_bps,
      sharePrice: row.share_price,
    })),
  });
