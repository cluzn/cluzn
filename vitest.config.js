import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['test/unit/**/*.test.js'], restoreMocks: true, unstubGlobals: true },
});
