import { listGpuTerms, listGpus } from '../../repo/gpus.js';
import { findWorker } from '../../repo/machines.js';
import { listPriceHistory } from '../../repo/prices.js';

/** @param {import('../../create-app.js').Services} services */
export const gpus =
  ({ db, chain, deployed }) =>
  async () => {
    const [models, terms] = await Promise.all([
      listGpus(db.sql),
      listGpuTerms(db.sql, chain.id),
    ]);
    return {
      deployed,
      gpus: models.map((gpu) => ({
        id: gpu.gpu_id,
        name: gpu.name,
        pricePerHour: gpu.price_per_hour,
        updatedAt: gpu.updated_at,
        enabled: gpu.enabled,
      })),
      terms: terms.map(({ days, premium_bps }) => ({ days, premiumBps: premium_bps })),
    };
  };

/** What an hour cost on each day of the last 30 on which it changed. @param {import('../../create-app.js').Services} services */
export const gpuHistory =
  ({ db }) =>
  async () => ({
    days: (await listPriceHistory(db.sql)).map((row) => ({
      id: String(row.gpu_id),
      day: row.day,
      pricePerHour: row.price_per_hour,
    })),
  });

/** The worker reports every half hour at least. */
const SILENT = 45 * 60_000;

/** Who starts machines right now. "by_hand" unless a worker with a provider reported lately.
 * @param {import('../../create-app.js').Services} services */
export const machines =
  ({ db }) =>
  async () => {
    const worker = await findWorker(db.sql, 'compute');
    const isAutomatic =
      worker !== null &&
      worker.detail.automatic === true &&
      worker.detail.signs === true &&
      Date.now() - worker.seenAt < SILENT;
    return { started: isAutomatic ? 'automatically' : 'by_hand' };
  };
