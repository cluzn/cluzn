// Every example of the docs is run here as it stands, against the real contracts on a chain in memory.
// RECORD=1 writes the answers in examples/answers again.
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { format } from 'prettier';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_SITE } from '../../vite/docs/expand.js';
import { startLocalChain, usd } from './local.js';
import { serveChain } from './serve.js';

const run = promisify(execFile);
const RECORD = process.env.RECORD === '1';

/** @type {import('./local.js').LocalChain} */
let chain;
/** @type {import('./api.js').Api} */
let api;
/** @type {Awaited<ReturnType<typeof serveChain>>} */
let rpc;
/** @type {ReturnType<import('./api.js').Api['addKey']>} */
let key;

beforeAll(async () => {
  vi.stubEnv('VITE_CHAIN', 'mainnet');
  vi.resetModules();
  chain = await startLocalChain();
  const { startApi } = await import('./api.js');
  api = await startApi(chain);
  rpc = await serveChain(chain);
  await api.tell();
  key = api.addKey(['read', 'prepare']);
}, 60_000);
afterAll(() => {
  api?.stop();
  rpc?.close();
});

/** The example as the reader sees it, only with the address of this test. @param {string} name */
const read = (name) => readFileSync(`examples/${name}`, 'utf8').replaceAll(EXAMPLE_SITE, api.url);

/** @param {string} url @param {Record<string, string>} [headers] */
async function countTools(url, headers = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }),
  );
  const { tools } = await client.listTools();
  await client.close();
  return tools.length;
}

/** Splits a command like a shell does, as far as our examples need it. @param {string} command */
const wordsOf = (command) =>
  [...command.replaceAll('\\\n', ' ').matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    ([, double, single, bare]) =>
      single ?? (double ?? bare).replaceAll('$CLUZN_API_KEY', key.secret),
  );

/** @param {string} name @param {Record<string, string>} [env] */
const runNode = (name, env = {}) =>
  run(process.execPath, [`examples/${name}`], {
    env: { SystemRoot: process.env.SystemRoot, CLUZN_URL: api.url, ...env },
    timeout: 25_000,
  });

describe('the examples', { timeout: 30_000 }, () => {
  it('are all tested here', () => {
    expect(readdirSync('examples').sort()).toEqual([
      'agent.js',
      'answers',
      'claude-code-key.sh',
      'claude-code.sh',
      'claude-desktop.json',
      'cursor.json',
      'error.json',
      'get.sh',
      'mcp-client.js',
      'post.sh',
      'quote.js',
      'requests.json',
      'vscode.json',
      'with-key.sh',
    ]);
  });

  it('show requests and answers as the functions give them', async () => {
    const requests = JSON.parse(read('requests.json'));
    for (const [name, input] of Object.entries(requests)) {
      const response = await fetch(`${api.url}/api/v1/tools/${name}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      const text = await response.text();
      expect(response.status, text).toBe(200);
      const file = `examples/answers/${name}.json`;
      if (RECORD) writeFileSync(file, await format(text, { parser: 'json', printWidth: 88 }));
      // Only the time is another one in every run.
      const timeless = (/** @type {string} */ json) =>
        JSON.parse(
          json
            .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time')
            .replaceAll(/\d{1,2} [A-Z][a-z]{2,3} \d{4}/g, 'day'),
        );
      expect(timeless(text), name).toEqual(timeless(readFileSync(file, 'utf8')));
    }
    expect(readdirSync('examples/answers').sort()).toEqual(
      Object.keys(requests)
        .map((name) => `${name}.json`)
        .sort(),
    );
  });

  it('show an error as the API gives it', async () => {
    const response = await fetch(`${api.url}/api/v1/tools/cluzn_agent_record?agentId=999`);
    const { error } = await response.json();
    expect(error).toEqual({
      ...JSON.parse(read('error.json')).error,
      requestId: expect.stringMatching(/^[\da-f-]{36}$/),
    });
  });

  it('connect clients with the remote server', async () => {
    expect(await countTools(JSON.parse(read('cursor.json')).mcpServers.cluzn.url)).toBe(7);
    const { type, url } = JSON.parse(read('vscode.json')).servers.cluzn;
    expect(type).toBe('http');
    expect(await countTools(url)).toBe(7);
    // The command itself would change the settings of whoever runs the tests, so only its parts are used.
    const plain = wordsOf(read('claude-code.sh'));
    expect(plain.slice(0, 6)).toEqual(['claude', 'mcp', 'add', '--transport', 'http', 'cluzn']);
    expect(await countTools(plain[6])).toBe(7);
    const withKey = wordsOf(read('claude-code-key.sh'));
    expect(withKey[7]).toBe('--header');
    const [name, value] = withKey[8].split(': ');
    expect(await countTools(withKey[6], { [name]: value })).toBe(7);
    await expect(countTools(withKey[6], { [name]: 'Bearer clz_no' })).rejects.toThrow('revoked');
  });

  it('connect clients with the local server', async () => {
    const { command, args, env } = JSON.parse(read('claude-desktop.json')).mcpServers.cluzn;
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command,
        args: args.map((/** @type {string} */ text) => text.replace('/path/to/cluzn/', '')),
        env: { PATH: process.env.PATH ?? '', ...env },
        stderr: 'ignore',
      }),
    );
    expect((await client.listTools()).tools).toHaveLength(7);
    await client.close();
  });

  it.each(['get.sh', 'post.sh', 'with-key.sh'])('%s gets an answer', async (name) => {
    const [command, ...rest] = wordsOf(read(name));
    expect(command).toBe('curl');
    const { stdout } = await run('curl', ['--silent', '--show-error', ...rest]);
    expect(JSON.parse(stdout).ok).toBe(true);
    if (name === 'with-key.sh') {
      expect([...api.counts.keys()].some((bucket) => bucket.startsWith('tools:key:'))).toBe(true);
    }
  });

  it('ask from JavaScript', async () => {
    const quote = await runNode('quote.js');
    expect(quote.stdout).toMatch(/^Fee 0\.10 USDG, to repay 5\.10 USDG by 20/);
    expect(quote.stdout).toContain('Invite: open');
    const client = await runNode('mcp-client.js');
    expect(client.stdout).toContain('cluzn_prepare_transaction\n');
    expect(client.stdout.trim()).toMatch(/5\.10 USDG$/);
  });

  it('let an agent borrow, sign by itself and repay', async () => {
    const secret = generatePrivateKey();
    const { address } = privateKeyToAccount(secret);
    await chain.actAs(address);
    await chain.giveUsdg(address, 1);
    const env = {
      RPC_URL: `http://127.0.0.1:${rpc.port}`,
      AGENT_ID: '2',
      AGENT_PRIVATE_KEY: secret,
      CLUZN_POOL: chain.addresses.CluznPool,
    };
    await api.does(address, api.writes.register('Nova', ''));
    await expect(runNode('agent.js', env)).rejects.toThrow('No line is open. Ways to one: Invite');

    const sponsor = /** @type {`0x${string}`} */ (`0x${'33'.repeat(20)}`);
    await api.does(sponsor, api.writes.invite(2n, usd(5), usd(5.1)));
    // Somebody who changes the contract in the answer gets no signature.
    const elsewhere = { ...env, CLUZN_POOL: chain.addresses.CluznRouter };
    await expect(runNode('agent.js', elsewhere)).rejects.toThrow('Nothing was signed');
    const { stdout } = await runNode('agent.js', env);
    expect(stdout).toBe(
      'Borrowing 5.00 USDG on line 2, to repay: 5.10 USDG\nDrawn\nWorking\nRepaid 5.1 USDG\n',
    );
    expect(await chain.balance(chain.addresses.usdg, address)).toBe(usd(0.9));
  });

  it('never sign on a real chain', async () => {
    const env = { RPC_URL: 'https://rpc.example.test', AGENT_PRIVATE_KEY: generatePrivateKey() };
    await expect(runNode('agent.js', env)).rejects.toThrow('does not sign on a real chain');
  });
});
