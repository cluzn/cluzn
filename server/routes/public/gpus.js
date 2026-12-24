import { listGpuTerms, listGpus } from '../../repo/gpus.js';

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
