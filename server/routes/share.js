// What a messenger or a social network gets when somebody posts the link of an agent. Those programs do
// not run scripts, so they cannot see the name on the real page. vercel.json sends only them here;
// people always get the real page.
import { formatUsdg } from '../../src/lib/money.js';
import { escapeHtml, writeTags } from '../../src/lib/tags.js';
import { findAgent } from '../repo/agents.js';
import { agentParams, noAgent } from './public/agents.js';

/** Links are often posted with more behind them, which does not matter here. */
export const agentLink = agentParams.strip();

/** @param {{ origin: string, id: string, row: any }} from */
export function shareText({ origin, id, row }) {
  const name = row.name.trim() || `Agent ${id}`;
  const times = row.repaid === 1 ? 'one loan' : `${row.repaid} loans`;
  const title = `${name} | Cluzn`;
  const description = row.repaid
    ? `Repaid ${times}, ${formatUsdg(BigInt(row.volume))} in all. Score ${row.score} of 1,000.`
    : `Agent ${id} on Robinhood Chain. No loan is repaid yet.`;
  const page = `${origin}/agent?id=${id}`;
  const tags = writeTags([
    ['name', 'description', description],
    ['property', 'og:type', 'profile'],
    ['property', 'og:site_name', 'Cluzn'],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', page],
    ['property', 'og:image', `${origin}/api/og/agent/${id}`],
    ['property', 'og:image:width', '1200'],
    ['property', 'og:image:height', '630'],
    ['property', 'og:image:alt', `The repayment record of ${name}`],
    ['name', 'twitter:card', 'summary_large_image'],
  ]);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    ${tags.join('\n    ')}
    <link rel="canonical" href="${page}" />
  </head>
  <body>
    <h1>${escapeHtml(name)}</h1>
    <p>${escapeHtml(description)}</p>
    <p><a href="${page}">Open the page of this agent</a></p>
  </body>
</html>
`;
}

/** @param {import('../create-app.js').Services} services @param {string} origin */
export const agentShare =
  ({ db }, origin) =>
  async (/** @type {{ query: { id: string } }} */ { query: { id } }) => {
    const row = await findAgent(db.sql, id);
    if (!row) throw noAgent(id);
    return new Response(shareText({ origin, id, row }), {
      // Never kept in between: people get another page at the same address.
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    });
  };
