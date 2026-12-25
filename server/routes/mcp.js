// The remote MCP server: Streamable HTTP without sessions. Every request brings all it needs, so any
// instance of the API can answer it.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { createMcpServer } from '../mcp/server.js';
import { createCaller } from '../public-tools.js';

/** Clients of the version 2025-03-26 may send several messages at once. More would only be a way around the limits. */
const MOST_MESSAGES = 10;
const message = z.record(z.string(), z.unknown());
const body = z.union([message, z.array(message).min(1).max(MOST_MESSAGES)]);

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 * @param {readonly string[]} origins
 */
export function addMcpRoutes(route, services, origins) {
  // There is no GET and no DELETE: without a session there is nothing to listen to and nothing to end.
  route('POST', '/api/mcp', { limit: 'read', open: true, body }, async (visit) => {
    // Programs send no origin. A page of somebody else does, and must not use the visitor's connection.
    if (visit.request.headers.has('origin') && !origins.includes(visit.origin)) {
      throw new HttpError(403, 'wrong_origin', 'Other sites cannot use this server from a page.');
    }
    const server = createMcpServer({
      call: createCaller(services, visit),
      chainId: () => services.chain.id,
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(visit.request, { parsedBody: visit.body });
    } finally {
      await server.close();
    }
  });
}
