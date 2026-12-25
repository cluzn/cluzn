// The MCP server for clients that start a command on the same computer. It passes every call on to the
// public API and needs no secret. stdout belongs to the protocol, so everything else goes to stderr.
//
//   CLUZN_URL=http://localhost:5173 node mcp/stdio.js
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from '../server/mcp/server.js';

const TIMEOUT = 25_000;

/** Libraries write here too, and one stray line would break the connection. */
console.log = console.error;
console.info = console.error;
console.debug = console.error;

/** @param {string | undefined} value */
function siteFrom(value) {
  const url = value && URL.canParse(value) ? new URL(value) : null;
  if (url && /^https?:$/.test(url.protocol)) return url.origin;
  console.error('Set CLUZN_URL to the address of Cluzn, for example http://localhost:5173');
  process.exit(1);
}

const site = siteFrom(process.env.CLUZN_URL);
/** Optional. It only raises the limit from 60 to 1,000 calls an hour. */
const key = process.env.CLUZN_API_KEY?.trim();

/** @param {string} path @param {unknown} [input] sent as POST when there is one */
async function ask(path, input) {
  let response;
  try {
    response = await fetch(site + path, {
      method: input === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        ...(key && { authorization: `Bearer ${key}` }),
      },
      body: input === undefined ? undefined : JSON.stringify(input),
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch (error) {
    const { name } = /** @type {Error} */ (error);
    console.error(`${site} did not answer: ${name}`);
    throw new Error(`${site} did not answer. Try again soon.`, { cause: error });
  }
  const answer = await response.json().catch(() => null);
  if (response.ok && answer) return answer;
  throw new Error(answer?.error?.message ?? `${site} answered with an error (${response.status}).`);
}

const server = createMcpServer({
  call: (tool, input) => ask(`/api/v1/tools/${tool.name}`, input ?? {}),
  chainId: async () => (await ask('/api/health')).chain.id,
});
await server.connect(new StdioServerTransport());
console.error(`Cluzn is ready and asks ${site}`);
