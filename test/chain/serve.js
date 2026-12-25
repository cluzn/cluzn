// The chain in memory behind an address on this computer, for programs that need an RPC.
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';

/** @typedef {import('./local.js').LocalChain} LocalChain */

/**
 * Answers for the chain, from the one in memory. No request of a test reaches a real one.
 *
 * @param {LocalChain} chain
 * @param {{ id: number, method: string, params?: any[] }} call
 */
export async function chainAnswer({ provider }, { id, method, params }) {
  try {
    return { jsonrpc: '2.0', id, result: await provider.request({ method, params }) };
  } catch (error) {
    const { message, data, code = -32000 } = /** @type {any} */ (error);
    // Hardhat packs what the contract answered into an object. A real node sends it as it is.
    return { jsonrpc: '2.0', id, error: { code, message, data: data?.data ?? data } };
  }
}

/** @param {import('node:http').Server} server @returns {Promise<string>} its port */
export const listen = (server) =>
  new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve(String(/** @type {import('node:net').AddressInfo} */ (server.address()).port)),
    ),
  );

/** @param {LocalChain} chain */
export async function serveChain(chain) {
  const server = createServer(async (request, response) => {
    const body = JSON.parse(await text(request));
    const answer = Array.isArray(body)
      ? await Promise.all(body.map((call) => chainAnswer(chain, call)))
      : await chainAnswer(chain, body);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(answer));
  });
  const port = await listen(server);
  return { port, close: () => server.close() };
}
