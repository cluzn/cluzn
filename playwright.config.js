import { defineConfig, devices } from '@playwright/test';

// Tests the built site with a wallet of its own (test/e2e/wallet.js). Reown and the chain are answered
// by the tests, so no result depends on another service.
// The API of the tests reads the addresses of mainnet, like the site. The chain behind them is in memory.
process.env.VITE_CHAIN = 'mainnet';

export default defineConfig({
  testDir: 'test/e2e',
  // Starts the site and an API with a database of its own, and takes both away again.
  globalSetup: './test/e2e/site.js',
  timeout: 40_000,
  expect: { timeout: 12_000 },
  // Every page draws 3D scenes, and all of them share one graphics card. More at once get in each other's way.
  workers: 2,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  // The browser that every Windows computer has, so nothing has to be downloaded.
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel: 'msedge' } },
    { name: 'phone', use: { ...devices['Pixel 7'], channel: 'msedge' }, grep: /@phone/ },
  ],
});
