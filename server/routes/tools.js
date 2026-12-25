// The seven functions for programs that do not speak MCP. Any site may call them, because they only read
// public data, know no cookies and send nothing.
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { openApi } from '../openapi.js';
import { createCaller } from '../public-tools.js';
import { findTool } from '../tools/index.js';

const params = z.strictObject({ name: z.string().max(64) });
// What is in it is checked by the function itself, with the shape that is also published.
const query = z.record(z.string(), z.string());
const body = z.record(z.string(), z.unknown());

/**
 * @param {ReturnType<typeof import('../guard.js').createGuard>} route
 * @param {import('../create-app.js').Services} services
 */
export function addToolRoutes(route, services) {
  const everybody = /** @type {const} */ ({ limit: 'read', open: true, cors: true });
  /** @param {import('../guard.js').Visit} visit @param {unknown} input */
  const answer = (visit, input) => {
    const tool = findTool(visit.params.name);
    if (!tool) {
      throw new HttpError(404, 'unknown_function', 'There is no function with this name.');
    }
    return createCaller(services, visit)(tool, input);
  };

  route('GET', '/api/v1/openapi.json', { ...everybody, cache: { fresh: 300, stale: 3_600 } }, () =>
    openApi(),
  );
  route('GET', '/api/v1/tools/:name', { ...everybody, params, query }, (visit) =>
    answer(visit, visit.query),
  );
  route('POST', '/api/v1/tools/:name', { ...everybody, params, body }, (visit) =>
    answer(visit, visit.body),
  );
}
