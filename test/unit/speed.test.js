// What the home page needs to be quick on a slow phone. The times themselves are in test/e2e.
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const files = readdirSync('src/pages/home').filter((name) => name.endsWith('.js'));

it('reads the chain on the home page without a second way to the library', () => {
  // `import('viem')` beside the client made the builder put the wallet window into the same files.
  for (const name of files) {
    expect(readFileSync(`src/pages/home/${name}`, 'utf8'), name).not.toMatch(/import\('viem/);
  }
});
