// npm run indexer:rebuild reads the chain from the deployment on and replaces the copy in the database.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readEnv, workerShape } from '../../server/env.js';
import { SAFE } from './config.js';
import { startIndexer } from './start.js';

/** @param {{ source: import('./source.js').Source, store: import('./store.js').Store, first: bigint, safe?: bigint }} parts */
export async function rebuild({ source, store, first, safe = SAFE }) {
  const head = await source.head();
  const goal = head - safe;
  /** @type {import('./events.js').ChainEvent[]} */
  const events = [];
  let next = await source.block(first - 1n);
  while (next.block < goal) {
    const part = await source.read(next.block + 1n, goal);
    events.push(...part.events);
    next = { ...next, ...part.position };
  }
  // In one piece at the end, so the site shows the old copy until the new one is complete.
  await store.replace({ next, head, events });
  return { events: events.length, block: next.block };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const parts = startIndexer(readEnv(workerShape).values);
  if (!parts) process.exitCode = 1;
  else {
    try {
      const { events, block } = await rebuild(parts);
      console.log(`Done. ${events} events up to block ${block}.`);
    } catch (error) {
      // Only the name: the message of viem holds the address of the node, with our key in it.
      const { name } = /** @type {Error} */ (error);
      console.error(`Nothing was changed. The chain or the database did not answer (${name}).`);
      process.exitCode = 1;
    }
  }
}
