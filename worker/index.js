// The process that never sleeps: "npm run worker". It runs on a computer of the operator, never on
// Vercel, because it holds the keys.
import { existsSync } from 'node:fs';
import { readEnv, reportEnv, workerShape } from '../server/env.js';
import { EVERY } from './compute/config.js';
import { startCompute } from './compute/start.js';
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

const stops = startParts([{ name: 'Machines', start: computePart }]);
if (stops.length === 0) process.exitCode = 1;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const stop of stops) stop();
    console.log('Stopping after the round that runs now.');
  });
}
