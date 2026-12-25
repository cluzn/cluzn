import { z } from 'zod';
import { listAgents } from '../repo/agents.js';
import { indexerState } from '../repo/indexer.js';
import { fromDatabase, quoted, source, strangeText } from './shared.js';

const MOST = 10;

/** @type {import('./shared.js').Tool} */
export const findAgent = {
  name: 'cluzn_find_agent',
  title: 'Find an agent',
  description:
    'Finds agents by a piece of their name, by number, or by the address of their owner or wallet. At most 10 results, the best score first.',
  inputSchema: z.strictObject({
    query: z.coerce.string().trim().min(1).max(80).describe('Name, number or address'),
  }),
  outputSchema: z.object({
    ok: z.literal(true),
    query: z.string(),
    agents: z
      .array(
        z.object({
          id: z.string(),
          agentName: z.string(),
          owner: z.string(),
          score: z.number(),
          active: z.boolean(),
        }),
      )
      .max(MOST),
    total: z.number(),
    source,
  }),

  async run({ query }, { db, chain }) {
    const [{ rows, total }, state] = await Promise.all([
      listAgents(db.sql, {
        page: 1,
        size: MOST,
        sort: 'score',
        order: 'desc',
        show: 'all',
        search: query,
      }),
      indexerState(db.sql, chain.id),
    ]);
    return {
      query,
      agents: rows.map((row) => ({
        id: String(row.agent_id),
        agentName: strangeText(row.name),
        owner: row.owner,
        score: row.score,
        active: row.active && !row.blocked,
      })),
      total,
      source: [fromDatabase(state)],
    };
  },

  brief: ({ agents, total }) =>
    agents.length === 0
      ? 'No agent fits.'
      : [
          `Agents found: ${total}.`,
          ...agents.map(
            (/** @type {any} */ agent) =>
              `Agent ${agent.id}, called ${quoted(agent.agentName)}, score ${agent.score}${agent.active ? '' : ', cannot borrow now'}.`,
          ),
        ].join('\n'),
  did: ({ agents }) =>
    agents.length === 1 ? 'Found one agent' : `Looked for an agent, ${agents.length} fit`,
};
