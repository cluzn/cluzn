// How programs of others use the seven functions: over MCP, over REST, with a key or without one. Both
// doors count the same calls and refuse the same things.
import { HttpError } from './errors.js';
import { scopeFor } from './keys.js';
import { createContext } from './tools/shared.js';
import { runTool } from './tools/index.js';

/** The answer of HTTP to what went wrong. Everything else is 422: understood, but not possible. */
const STATUS = /** @type {Record<string, number>} */ ({
  invalid_input: 400,
  not_found: 404,
  not_deployed: 503,
  chain_unavailable: 503,
  timeout: 503,
  failed: 503,
});

/**
 * @param {import('./create-app.js').Services} services
 * @param {Pick<import('./guard.js').Visit, 'key' | 'spend'>} visit
 * @returns {(tool: import('./tools/index.js').Tool, input: unknown) => Promise<any>} throws an HttpError
 */
export const createCaller = (services, { key, spend }) =>
  async function call(tool, input) {
    const scope = scopeFor(tool.name);
    if (key && !key.scopes.includes(scope)) {
      throw new HttpError(
        403,
        'missing_scope',
        `This API key may not ${scope}. Create one that may.`,
      );
    }
    await spend();
    const result = await runTool(tool, input, createContext(services));
    if (!result.ok) {
      const { code, message } = result;
      throw new HttpError(STATUS[code] ?? 422, code, message);
    }
    return result;
  };
