// Runs the API on this computer only. Vite forwards /api to it.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { toNodeListener } from './node-adapter.js';

if (existsSync('.env')) process.loadEnvFile('.env');
// Loaded after the file above, because the app reads the environment when it starts.
const { handle } = await import('./app.js');

const port = Number(process.env.API_PORT || 3001);
const origin = `http://127.0.0.1:${port}`;
createServer(toNodeListener(handle, origin)).listen(port, '127.0.0.1', () => {
  console.log(`API ready on ${origin}/api/health`);
});
