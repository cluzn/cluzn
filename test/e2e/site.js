// The built site on port 4173, with an API that has a test database. Port 3001 stays free for work.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { migrate } from '../../db/migrate.js';
import { createChainReader } from '../../server/chain.js';
import { createApp } from '../../server/create-app.js';
import { createDb } from '../../server/db.js';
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
    // Nobody answers here. A signature of an ordinary wallet can be checked without asking.
    const reader = createChainReader({ chain, urls: ['http://127.0.0.1:9'] });
    const { handle } = createApp({
      services: {
        db: createDb(await place.appUrl()),
        chain,
        // The chain of a test lives in the process of that test, so the API cannot ask it.
        reader: { ...reader, controls: async () => true },
        deployed: true,
      },
      origins: [SITE],
      ipSecret: 'test',
      secure: false,
    });
    server = createServer(toNodeListener(handle, `http://127.0.0.1:${API_PORT}`));
    await new Promise((resolve) => server?.listen(API_PORT, '127.0.0.1', () => resolve(null)));
    await siteAnswers();
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}
