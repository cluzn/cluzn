import { defineConfig } from '@playwright/test';

// Measures the built home page on a slow phone. Apart from the other browser tests, because times are
// only worth something when nothing else runs: `npm run test:speed`.
export default defineConfig({
  testDir: '.',
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4174', channel: 'msedge' },
  webServer: { command: 'node test/speed/serve.js', cwd: '../..', url: 'http://localhost:4174' },
});
