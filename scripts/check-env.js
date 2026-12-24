// Says which settings are missing or wrong in .env. It never prints a value.
import { existsSync } from 'node:fs';
import { apiShape, migrationShape, readEnv, reportEnv, workerShape } from '../server/env.js';

if (existsSync('.env')) process.loadEnvFile('.env');
else console.warn('There is no .env file. Copy .env.example to .env and fill it in.');

const complete = Object.entries({ API: apiShape, Migrations: migrationShape, Worker: workerShape })
  .map(([part, shape]) => reportEnv(part, readEnv(shape)))
  .every(Boolean);

if (complete) console.log('Every setting is present and has the right form.');
else process.exitCode = 1;
