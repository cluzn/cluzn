// The process that never sleeps: "npm run worker". It runs on a computer of the operator, never on
// Vercel, because it holds the keys.
import { existsSync } from 'node:fs';
import { readEnv, reportEnv, workerShape } from '../server/env.js';
import { startAssistant } from './ai/start.js';
import { EVERY } from './compute/config.js';
import { startCompute } from './compute/start.js';
import { POLL } from './indexer/config.js';
import { startIndexer } from './indexer/start.js';
import { startParts } from './parts.js';
import { repeat } from './repeat.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = readEnv(workerShape);
reportEnv('Worker', env);

function computePart() {
  const compute = startCompute(env.values);
  if (!compute) return null;
  const { tick, watch, proposePrices, check, active } = compute;
  console.log(`Machines: running. Provider: ${active.name}.`);
  return [
    repeat('Jobs', EVERY.jobs, tick),
    // Without a provider that can be asked there is nothing to compare a price with.
    ...(active.automatic ? [repeat('Prices', EVERY.prices, proposePrices)] : []),
    repeat('Daily check', EVERY.check, check),
    ...(watch ? [repeat('Watchdog', EVERY.watchdog, watch)] : []),
  ];
}

function indexerPart() {
  const parts = startIndexer(env.values);
  if (!parts) return null;
  const { indexer } = parts;
  return [indexer.stop, repeat('Indexer', POLL, indexer.poll)];
}

const stops = startParts([
  { name: 'Indexer', start: indexerPart },
  { name: 'Machines', start: computePart },
  { name: 'Assistant', start: () => startAssistant(env.values) },
]);
if (stops.length === 0) process.exitCode = 1;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const stop of stops) stop();
    console.log('Stopping after the round that runs now.');
  });
}
