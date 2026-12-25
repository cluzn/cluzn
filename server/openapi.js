// Describes the REST API for programs. Made from the same shapes that check every request, so that the
// description can never say something else than the server does.
import { z } from 'zod';
import pkg from '../package.json' with { type: 'json' };
import { LIMITS } from './limits.js';
import { TOOLS } from './tools/index.js';

/** @param {import('zod').ZodType} schema @param {'input' | 'output'} io @returns {any} */
function shapeOf(schema, io) {
  const shape = z.toJSONSchema(schema, { io });
  // Said once for the whole document by its version.
  delete shape.$schema;
  return shape;
}

const failure = (/** @type {string} */ description) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});
const FAILURES = {
  400: failure('The input does not fit.'),
  401: failure('The API key does not exist or was revoked.'),
  403: failure('The API key does not have the scope for this function.'),
  404: failure('What was asked for does not exist.'),
  422: failure('Understood, but not possible. The message says why.'),
  429: failure('The calls of this hour are used up. Retry-After says how many seconds to wait.'),
  503: failure('The chain or the server cannot answer right now.'),
};

/** @param {import('./tools/index.js').Tool} tool */
function pathOf(tool) {
  const input = shapeOf(tool.inputSchema, 'input');
  const needed = new Set(input.required);
  const shared = {
    summary: tool.title,
    description: tool.description,
    responses: {
      200: {
        description: 'The result',
        content: { 'application/json': { schema: shapeOf(tool.outputSchema, 'output') } },
      },
      ...FAILURES,
    },
  };
  return {
    get: {
      operationId: `${tool.name}_get`,
      ...shared,
      parameters: Object.entries(input.properties).map(([name, { description, ...schema }]) => ({
        name,
        in: 'query',
        required: needed.has(name),
        ...(description && { description }),
        schema,
      })),
    },
    post: {
      operationId: tool.name,
      ...shared,
      requestBody: { required: true, content: { 'application/json': { schema: input } } },
    },
  };
}

export const openApi = () => ({
  openapi: '3.1.0',
  info: {
    title: 'Cluzn',
    version: pkg.version,
    description: `Reads public data about credit and compute for agents on Robinhood Chain, and prepares unsigned transactions. It never signs and never sends. Without a key ${LIMITS.tools.perIp} calls an hour are possible, with a key ${LIMITS.tools.perKey}. The contracts have not been audited.`,
  },
  servers: [{ url: '/' }],
  // Either nothing or a key.
  security: [{}, { apiKey: [] }],
  paths: Object.fromEntries(TOOLS.map((tool) => [`/api/v1/tools/${tool.name}`, pathOf(tool)])),
  components: {
    securitySchemes: {
      apiKey: { type: 'http', scheme: 'bearer', description: 'A key from /app/keys' },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message', 'requestId'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              requestId: { type: 'string' },
            },
          },
        },
      },
    },
  },
});
