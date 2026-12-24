import pkg from '../../package.json' with { type: 'json' };

/** Says that the API itself is up. @param {import('viem').Chain} chain */
export const health =
  ({ id, name }) =>
  () => ({
    version: pkg.version,
    chain: { id, name },
    time: new Date().toISOString(),
  });
