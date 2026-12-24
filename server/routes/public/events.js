import { latestEvents } from '../../repo/events.js';

const COUNT = 20;

/** What the strip calls an event of the contracts, and which of its values it shows.
 * @type {Record<string, (args: Record<string, string>) => object>} */
const KINDS = {
  Drawn: ({ agentId, amount }) => ({ kind: 'loan_drawn', agentId, amount }),
  Repaid: ({ agentId, amount }) => ({ kind: 'loan_repaid', agentId, amount }),
  LineOpened: ({ agentId, limit }) => ({ kind: 'line_opened', agentId, amount: limit }),
  Bought: ({ minutes_ }) => ({ kind: 'gpu_bought', minutes: Number(minutes_) }),
  BoughtAndBurnt: ({ clznBurnt }) => ({ kind: 'clzn_burned', amount: clznBurnt }),
};

/** @param {import('../../create-app.js').Services} services */
export const events =
  ({ db, chain, deployed }) =>
  async () => {
    const rows = await latestEvents(db.sql, { chainId: chain.id, count: COUNT });
    return {
      deployed,
      events: rows.map(({ name, args, tx_hash, block_number, block_time }) => ({
        ...KINDS[name](args),
        txHash: tx_hash,
        block: block_number,
        time: block_time,
      })),
    };
  };
