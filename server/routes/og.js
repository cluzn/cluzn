// Pictures for link previews. Most services only take PNG, so it is not an SVG.
import { drawAgentCard } from '../og/agent-card.js';
import { findAgent, loansOf } from '../repo/agents.js';
import { describeLoans, noAgent } from './public/agents.js';

/** More would not fit into the picture. */
const MOST_LOANS = 120;

/** @param {import('../create-app.js').Services} services */
export const agentImage =
  ({ db, chain }) =>
  async (/** @type {{ params: { id: string } }} */ { params: { id } }) => {
    const [row, loans] = await Promise.all([
      findAgent(db.sql, id),
      loansOf(db.sql, { chainId: chain.id, id, count: MOST_LOANS }),
    ]);
    if (!row) throw noAgent(id);
    const image = drawAgentCard({
      id,
      name: row.name,
      score: row.score,
      repaid: row.repaid,
      volume: BigInt(row.volume),
      loans: describeLoans(loans)
        .map(({ amount, outcome }) => ({ amount: BigInt(amount), outcome }))
        .reverse(),
    });
    return new Response(image, {
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600',
      },
    });
  };
