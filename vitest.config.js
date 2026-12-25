import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/{unit,db,chain,contracts/extra}/**/*.test.js'],
    restoreMocks: true,
    unstubGlobals: true,
    // Whatever .env says, tests never read the chain with real money on it.
    env: { VITE_CHAIN: 'testnet' },
  },
});
