// Puts the API together from its parts. Reads no settings, so that tests can bring their own parts.
import { sessionCookie } from './auth/cookie.js';
import { createGuard } from './guard.js';
import { API_HEADERS } from './headers.js';
import { createLimiter } from './limits.js';
import { createRouter } from './router.js';
import { addAiRoutes } from './routes/ai.js';
import { addAuthRoutes } from './routes/auth.js';
import { addComputeRoutes } from './routes/compute.js';
import { health } from './routes/health.js';
import { addKeyRoutes } from './routes/keys.js';
import { addMcpRoutes } from './routes/mcp.js';
import { addOperatorRoutes } from './routes/operator.js';
import { agentImage } from './routes/og.js';
import { agentLink, agentShare } from './routes/share.js';
import { addPublicRoutes } from './routes/public/index.js';
import { agentParams } from './routes/public/agents.js';
import { addStarterRoutes } from './routes/starter.js';
import { addToolRoutes } from './routes/tools.js';

/**
 * What the routes work with. Tests bring their own.
 *
 * @typedef {object} Services
 * @property {import('./db.js').Db} db
 * @property {import('viem').Chain} chain
 * @property {Pick<ReturnType<typeof import('./chain.js').createChainReader>, 'head' | 'pool' | 'score' | 'contracts' | 'isSignedBy' | 'controls' | 'job' | 'order' | 'starterLine' | 'sent'>} reader
 * @property {import('viem').PublicClient} client asks the chain for the functions in server/tools
 * @property {boolean} deployed
 * @property {import('./profile.js').ReadProfile} readProfile fetches what an owner wrote about an agent
 * @property {readonly string[]} operators wallets that may open /operator, in lower case
 * @property {import('./field-crypto.js').FieldCrypto | null} crypto null without FIELD_KEY
 * @property {import('./ai/gateway.js').Gateway | null} gateway the way to the model, null without its settings
 */

/**
 * @param {object} options
 * @param {Services} options.services
 * @param {string[]} options.origins
 * @param {string} [options.ipSecret] without it, routes with a limit do not answer
 * @param {boolean} [options.secure] false only for http on this computer, where browsers refuse such cookies
 * @param {Parameters<typeof createRouter>[0]} [options.router]
 */
export function createApp({ services, origins, ipSecret, secure = true, router: options }) {
  const router = createRouter({ ...options, headers: API_HEADERS });
  const { sql } = services.db;
  const cookie = sessionCookie(secure);
  const limit = createLimiter({ sql });
  const route = createGuard({ router, origins, ipSecret, limit, sql, cookie });
  // No limit, because it does nothing that costs anything, and it must answer without a database.
  route('GET', '/api/health', { limit: null }, health(services.chain));
  addPublicRoutes(route, services);
  route('GET', '/api/og/agent/:id', { limit: 'read', params: agentParams }, agentImage(services));
  const share = agentShare(services, origins[0] ?? '');
  // Not under /api: vercel.json sends programs that build link previews here, at the address they asked for.
  route('GET', '/agent', { limit: 'read', query: agentLink }, share);
  addAuthRoutes(route, services, cookie);
  addStarterRoutes(route, services);
  addComputeRoutes(route, services);
  addOperatorRoutes(route, services);
  addAiRoutes(route, services);
  addKeyRoutes(route, services);
  addToolRoutes(route, services);
  addMcpRoutes(route, services, origins);
  return { handle: router.handle, route };
}
