// "npm run prices:propose": asks the provider once and puts proposals on /operator. It sends nothing.
import { existsSync } from 'node:fs';
import { readEnv, workerShape } from '../server/env.js';
import { startCompute } from './compute/start.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const compute = startCompute(readEnv(workerShape).values);
if (!compute) process.exitCode = 1;
else if (!compute.active.automatic) {
  console.log('Without COMPUTE_API_KEY there are no offers to compare. Set prices on /operator.');
} else {
  const made = await compute.proposePrices();
  console.log(made === 0 ? 'Every price still fits.' : `${made} new proposals wait on /operator.`);
}
