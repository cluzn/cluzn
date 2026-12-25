// Everything anyone may read without signing in. docs/API.md describes the answers.
import {
  agent,
  agentHistory,
  agentParams,
  agentProfile,
  agents,
  agentsQuery,
  historyQuery as pageQuery,
} from './agents.js';
import { contracts } from './contracts.js';
import { events } from './events.js';
import { gpuHistory, gpus, machines } from './gpus.js';
import { history, historyQuery, pool } from './pool.js';
import { status } from './status.js';

/** Seconds. Vercel answers by itself for this long, so many visitors cost one question to the database. */
const LIVE = { fresh: 30, stale: 60 };
const CALM = { fresh: 60, stale: 300 };
const RARE = { fresh: 3600, stale: 86_400 };

/**
 * @param {ReturnType<typeof import('../../guard.js').createGuard>} route
 * @param {import('../../create-app.js').Services} services
 */
export function addPublicRoutes(route, services) {
  const read = /** @type {const} */ ({ limit: 'read' });
  route('GET', '/api/public/status', { ...read, cache: { fresh: 15, stale: 30 } }, status(services));
  route('GET', '/api/public/events', { ...read, cache: LIVE }, events(services));
  route(
    'GET',
    '/api/public/agents',
    { ...read, cache: LIVE, query: agentsQuery },
    agents(services),
  );
  route(
    'GET',
    '/api/public/agents/:id',
    { ...read, cache: LIVE, params: agentParams },
    agent(services),
  );
  route(
    'GET',
    '/api/public/agents/:id/history',
    { ...read, cache: LIVE, params: agentParams, query: pageQuery },
    agentHistory(services),
  );
  route(
    'GET',
    '/api/public/agents/:id/profile',
    { limit: 'outside', cache: RARE, params: agentParams },
    agentProfile(services),
  );
  route('GET', '/api/public/gpus', { ...read, cache: CALM }, gpus(services));
  route('GET', '/api/public/gpus/history', { ...read, cache: CALM }, gpuHistory(services));
  route('GET', '/api/public/machines', { ...read, cache: CALM }, machines(services));
  route('GET', '/api/public/pool', { ...read, cache: LIVE }, pool(services));
  route(
    'GET',
    '/api/public/pool/history',
    { ...read, cache: RARE, query: historyQuery },
    history(services),
  );
  route('GET', '/api/public/contracts', { ...read, cache: CALM }, contracts(services));
}
