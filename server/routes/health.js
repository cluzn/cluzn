import { selectChain } from '../../src/config/chain.js';
import pkg from '../../package.json' with { type: 'json' };

/** @param {{ VITE_CHAIN?: string }} env */
export function health({ VITE_CHAIN }) {
  const { id, name } = selectChain(VITE_CHAIN);
  return () => ({
    version: pkg.version,
    chain: { id, name },
    time: new Date().toISOString(),
  });
}
