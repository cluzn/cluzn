import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['test/{unit,db}/**/*.test.js'], restoreMocks: true, unstubGlobals: true },
});
