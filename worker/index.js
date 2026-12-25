// The process that never sleeps: "npm run worker". It runs on a computer of the operator, never on
// Vercel, because it holds the keys.
import { existsSync } from 'node:fs';
import { readEnv, reportEnv, workerShape } from '../server/env.js';
import { EVERY } from './compute/config.js';
import { startCompute } from './compute/start.js';
import { repeat } from './repeat.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = readEnv(workerShape);
reportEnv('Worker', env);

const compute = startCompute(env.values);
if (!compute) process.exitCode = 1;
else {
  const { tick, watch, proposePrices, check, active } = compute;
  console.log(`The operator service runs. Provider: ${active.name}.`);
  const stops = [
    repeat('Jobs', EVERY.jobs, tick),
    // Without a provider that can be asked there is nothing to compare a price with.
    ...(active.automatic ? [repeat('Prices', EVERY.prices, proposePrices)] : []),
    repeat('Daily check', EVERY.check, check),
    ...(watch ? [repeat('Watchdog', EVERY.watchdog, watch)] : []),
  ];
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const stop of stops) stop();
      console.log('Stopping after the round that runs now.');
    });
  }
}
