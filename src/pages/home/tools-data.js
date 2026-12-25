// Example requests for the seven functions, and how to connect a client to them.

/** @type {Record<string, Record<string, unknown>>} Amounts are written the way people do, in USDG. */
export const EXAMPLES = {
  cluzn_protocol_status: {},
  cluzn_find_agent: { query: '1' },
  cluzn_agent_record: { agentId: '1' },
  cluzn_quote_line: { amount: '5' },
  cluzn_gpu_prices: {},
  cluzn_gpu_quote: { model: '1', hours: 10, termDays: 30 },
  cluzn_prepare_transaction: { action: 'draw', lineId: '1', amount: '5' },
};

/** @param {string} name */
export const toolPath = (name) => `/api/v1/tools/${name}`;

/** The request as a command that can be pasted. @param {string} origin @param {string} name */
export const toolRequest = (origin, name) =>
  [
    `curl ${origin}${toolPath(name)} \\`,
    `  -H 'content-type: application/json' \\`,
    `  -d '${JSON.stringify(EXAMPLES[name])}'`,
  ].join('\n');

/** @param {Record<string, unknown>} server */
const config = (server) => JSON.stringify({ mcpServers: { cluzn: server } }, null, 2);

/** @param {string} origin */
export const remoteSetup = (origin) => config({ type: 'http', url: `${origin}/api/mcp` });
export const localSetup = () => config({ command: 'node', args: ['mcp/stdio.js'] });
