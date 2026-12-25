// Both MCP servers, asked by the client of the SDK, with the real contracts on a chain in memory.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
import { parseAbi } from 'viem';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLocalChain } from './local.js';

/** One input that works and one that does not, for each function. @type {[string, object, object, RegExp][]} */
const CALLS = [
  ['cluzn_protocol_status', {}, { verbose: true }, /unrecognized/i],
  ['cluzn_find_agent', { query: 'Atlas' }, {}, /query/i],
  ['cluzn_agent_record', { agentId: '1' }, { agentId: 'one' }, /number of an agent/],
  ['cluzn_quote_line', { amount: '5', agentId: '1' }, { amount: '-5' }, /number like 25/],
  ['cluzn_gpu_prices', {}, { model: 'all' }, /unrecognized/i],
  ['cluzn_gpu_quote', { model: 'RTX 4090', hours: 10 }, { model: 'RTX 4090', hours: 0 }, /hours/],
  [
    'cluzn_prepare_transaction',
    { action: 'draw', lineId: '1', amount: '5' },
    { action: 'steal' },
    /action/,
  ],
];

/** @type {import('./local.js').LocalChain} */
let chain;
/** @type {import('./api.js').Api} */
let api;

beforeAll(async () => {
  vi.stubEnv('VITE_CHAIN', 'mainnet');
  vi.resetModules();
  chain = await startLocalChain();
  const { startApi } = await import('./api.js');
  api = await startApi(chain);
  await api.tell();
}, 60_000);
afterAll(() => api?.stop());
beforeEach(() => api.counts.clear());

/** @param {string} [key] @param {Record<string, string>} [headers] */
const remote = (key, headers = {}) =>
  new StreamableHTTPClientTransport(new URL('/api/mcp', api.url), {
    requestInit: { headers: { ...headers, ...(key && { authorization: `Bearer ${key}` }) } },
  });
/** @type {string} */
let logs = '';
/** @param {string} [key] */
function local(key) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['mcp/stdio.js'],
    env: { CLUZN_URL: api.url, ...(key && { CLUZN_API_KEY: key }) },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (data) => (logs += data));
  return transport;
}
/** @type {Client[]} */
const open = [];
/** @param {import('@modelcontextprotocol/sdk/shared/transport.js').Transport} transport */
async function connect(transport) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  open.push(client);
  await client.connect(transport);
  return client;
}
afterEach(async () => {
  await Promise.all(open.splice(0).map((client) => client.close()));
});
/** @param {Client} client @param {string} name @param {object} [input] @returns {Promise<any>} */
const call = (client, name, input = {}) =>
  client.callTool({ name, arguments: /** @type {any} */ (input) });

describe.each([
  ['the remote server', remote],
  ['the local server', local],
])('%s', { timeout: 30_000 }, (_name, transport) => {
  it('lists seven functions that only read', async () => {
    const client = await connect(transport());
    expect(client.getServerVersion()).toMatchObject({ name: 'cluzn', title: 'Cluzn' });
    expect(client.getInstructions()).toContain('have not been audited');
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(CALLS.map(([name]) => name));
    for (const { title, description, inputSchema, outputSchema, annotations } of tools) {
      expect(title && description).toBeTruthy();
      expect(inputSchema.additionalProperties).toBe(false);
      expect(outputSchema?.properties).toHaveProperty('source');
      expect(annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    }
  });

  it('answers good input in words and as data, and refuses bad input', async () => {
    const client = await connect(transport());
    // The client also compares every answer with the published shape.
    await client.listTools();
    for (const [name, good, bad, reason] of CALLS) {
      const result = await call(client, name, good);
      expect(result.isError, `${name}: ${result.content[0].text}`).toBeFalsy();
      expect(result.structuredContent.ok).toBe(true);
      expect(result.content[0].text.length).toBeGreaterThan(10);
      expect(result.content[0].text).not.toContain('card below');
      const refused = await call(client, name, bad);
      expect(refused.isError, name).toBe(true);
      expect(refused.content[0].text).toMatch(reason);
    }
  });

  it('says in one sentence what is not possible', async () => {
    const client = await connect(transport());
    const nobody = await call(client, 'cluzn_agent_record', { agentId: '999' });
    expect(nobody).toMatchObject({
      isError: true,
      content: [{ text: 'There is no agent with number 999.' }],
    });
    expect(nobody.structuredContent).toBeUndefined();
    const unknown = await call(client, 'cluzn_send_transaction');
    expect(unknown.isError).toBe(true);
  });

  it('has three documents and a prompt', async () => {
    const client = await connect(transport());
    const { resources } = await client.listResources();
    expect(resources.map(({ uri }) => uri)).toEqual([
      'cluzn://contracts',
      'cluzn://docs/lines',
      'cluzn://docs/scoring',
    ]);
    const texts = await Promise.all(
      resources.map(async ({ uri }) => {
        const { contents } = await client.readResource({ uri });
        return /** @type {{ text: string }} */ (contents[0]).text;
      }),
    );
    const { chainId, audited, contracts } = JSON.parse(texts[0]);
    expect({ chainId, audited }).toEqual({ chainId: 4663, audited: false });
    expect(contracts).toHaveLength(17);
    for (const { name, address, abi } of contracts) {
      expect(address, name).toBe(chain.addresses[name]);
      expect(parseAbi(abi).length, name).toBe(abi.length);
    }
    expect(texts[1]).toMatch(/^# The four ways to a line/);
    expect(texts[2]).toMatch(/^# Score and record/);
    expect(texts[1] + texts[2]).not.toContain('{{');
    await expect(client.readResource({ uri: 'cluzn://secrets' })).rejects.toThrow();

    expect((await client.listPrompts()).prompts).toMatchObject([
      { name: 'plan_a_loan', arguments: [{ name: 'amount', required: true }] },
    ]);
    const { messages } = await client.getPrompt({
      name: 'plan_a_loan',
      arguments: { amount: '5' },
    });
    expect(/** @type {any} */ (messages[0].content).text).toContain('borrow 5 USDG');
    await expect(
      client.getPrompt({ name: 'plan_a_loan', arguments: { amount: 'a lot' } }),
    ).rejects.toThrow();
  });

  it('stops after 60 calls an hour, and goes on with a key until it is revoked', async () => {
    const client = await connect(transport());
    api.counts.clear();
    const prices = () => call(client, 'cluzn_gpu_prices');
    for (let i = 0; i < 60; i += 20) {
      const results = await Promise.all(Array.from({ length: 20 }, prices));
      expect(results.filter(({ isError }) => isError)).toEqual([]);
    }
    const refused = await prices();
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toBe(
      'These were all 60 calls for this hour. The next ones are possible in 30 minutes. With a free API key from /app/keys you have 1,000 an hour.',
    );

    const key = api.addKey(['read']);
    const known = await connect(transport(key.secret));
    expect((await call(known, 'cluzn_gpu_prices')).isError).toBeFalsy();
    const prepare = await call(known, 'cluzn_prepare_transaction', CALLS[6][1]);
    expect(prepare.content[0].text).toBe('This API key may not prepare. Create one that may.');
    const [bucket] = [...api.counts.keys()].filter((name) => name.startsWith('tools:key:'));
    api.counts.set(bucket, 1_000);
    expect((await call(known, 'cluzn_gpu_prices')).content[0].text).toMatch(
      /^These were all 1,000/,
    );

    api.counts.clear();
    key.revoke();
    const gone = await call(known, 'cluzn_gpu_prices').catch((error) => error);
    expect(gone.isError ? gone.content[0].text : gone.message).toContain('was revoked');
  });
});

describe('the local server', () => {
  it('writes its own words only to stderr', async () => {
    await connect(local());
    await vi.waitFor(() => expect(logs).toContain(`Cluzn is ready and asks ${api.url}`));
  });

  it('does not start without an address', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['mcp/stdio.js'],
      env: { CLUZN_URL: 'file:///etc' },
      stderr: 'pipe',
    });
    let said = '';
    transport.stderr?.on('data', (data) => (said += data));
    await expect(connect(transport)).rejects.toThrow();
    expect(said).toContain('Set CLUZN_URL');
  });
});

describe('the door of the remote server', () => {
  const hello = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { capabilities: {}, clientInfo: { name: 'test', version: '1' } },
  };
  /** @param {unknown} body @param {Record<string, string>} [headers] @param {string} [method] */
  const send = (body, headers = {}, method = 'POST') =>
    fetch(`${api.url}/api/mcp`, {
      method,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });

  it.each(SUPPORTED_PROTOCOL_VERSIONS)('speaks version %s', async (protocolVersion) => {
    const { params } = hello;
    const response = await send({ ...hello, params: { ...params, protocolVersion } });
    expect(response.status).toBe(200);
    expect((await response.json()).result.protocolVersion).toBe(protocolVersion);
    // Nothing is remembered between two requests.
    expect(response.headers.get('mcp-session-id')).toBeNull();
  });

  it('refuses pages of others, large bodies, many messages and wrong keys', async () => {
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    expect((await send(list)).status).toBe(200);
    expect((await send(list, { origin: api.url })).status).toBe(200);
    const foreign = await send(list, { origin: 'https://elsewhere.test' });
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
    expect((await send(list, { origin: 'null' })).status).toBe(403);
    expect((await send({ ...list, params: { text: 'x'.repeat(65_536) } })).status).toBe(413);
    expect((await send(Array(11).fill(list))).status).toBe(400);
    expect((await send([list, { ...list, id: 2 }])).status).toBe(200);
    const wrong = await send(list, { authorization: 'Bearer clz_wrong' });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('www-authenticate')).toBe('Bearer');
    for (const method of ['GET', 'DELETE', 'OPTIONS']) {
      expect((await send(null, {}, method)).status, method).toBe(405);
    }
  });
});
