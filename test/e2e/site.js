// The built site on port 4173, with an API that has a test database. Port 3001 stays free for work.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { migrate } from '../../db/migrate.js';
import { createChainClient, createChainReader } from '../../server/chain.js';
import { createApp } from '../../server/create-app.js';
import { createDb } from '../../server/db.js';
import { createFieldCrypto } from '../../server/field-crypto.js';
import { toNodeListener } from '../../server/node-adapter.js';
import { selectChain } from '../../src/config/chain.js';
import { OWNER, createTestDatabase } from '../db/setup.js';

const SITE = 'http://localhost:4173';
const API_PORT = 3002;

async function siteAnswers() {
  for (let i = 0; i < 100; i += 1) {
    const response = await fetch(SITE).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('The built site did not start. Is port 4173 in use?');
}

export default async function start() {
  if (!OWNER) throw new Error('These tests need DATABASE_URL_OWNER in .env');
  const place = await createTestDatabase();
  const site = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview'], {
    env: { ...process.env, API_PORT: String(API_PORT) },
    stdio: 'ignore',
  });
  /** @type {import('node:http').Server | undefined} */
  let server;
  const stop = async () => {
    site.kill();
    server?.close();
    await place.remove();
  };
  try {
    await migrate(place.ownerUrl);
    const chain = selectChain('mainnet');
    const url = await place.appUrl();
    const db = createDb(url);
    const fieldKey = randomBytes(32).toString('hex');
    // A wallet that may open /operator. Its key is made for this run and goes to the tests, together
    // with what a worker needs that runs inside of one.
    const operator = generatePrivateKey();
    Object.assign(process.env, {
      TEST_OPERATOR_KEY: operator,
      TEST_DATABASE_URL: url,
      TEST_FIELD_KEY: fieldKey,
    });
    /** @param {string} port where the test answers for its chain */
    const appFor = (port) =>
      createApp({
        services: {
          db,
          chain,
          reader: createChainReader({ chain, urls: [`http://127.0.0.1:${port}`] }),
          client: createChainClient({ chain, urls: [`http://127.0.0.1:${port}`], batch: true }),
          gateway: null,
          deployed: true,
          operators: [privateKeyToAccount(operator).address.toLowerCase()],
          crypto: createFieldCrypto(fieldKey),
          readProfile: async () => null,
        },
        origins: [SITE],
        ipSecret: 'test',
        secure: false,
      }).handle;
    /** Every test has a chain of its own, and says where. @type {Map<string, ReturnType<typeof appFor>>} */
    const apps = new Map();
    server = createServer(
      toNodeListener((request, context) => {
        const port = request.headers.get('x-test-chain') ?? '9';
        const handle = apps.get(port) ?? appFor(port);
        apps.set(port, handle);
        // Every test is a visitor of its own. Together they would use up the sign-ins of one connection.
        return handle(request, {
          ...context,
          ip: request.headers.get('x-test-visitor') ?? context.ip,
        });
      }, `http://127.0.0.1:${API_PORT}`),
    );
    await new Promise((resolve) => server?.listen(API_PORT, '127.0.0.1', () => resolve(null)));
    await siteAnswers();
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}
