// What an API needs, with nothing behind it. A test replaces what it is about.
import { vi } from 'vitest';
import { selectChain } from '../src/config/chain.js';

/** @param {Partial<import('../server/create-app.js').Services['reader']>} [answers] @returns {any} */
export const fakeReader = (answers = {}) => ({
  head: vi.fn(),
  pool: vi.fn(),
  score: vi.fn(async () => 0),
  contracts: vi.fn(async () => []),
  isSignedBy: vi.fn(),
  controls: vi.fn(),
  job: vi.fn(async () => null),
  order: vi.fn(async () => null),
  starterLine: vi.fn(async () => 0n),
  sent: vi.fn(async () => null),
  ...answers,
});

/** @param {Partial<import('../server/create-app.js').Services> & { db: any }} services @returns {import('../server/create-app.js').Services} */
export const fakeServices = (services) => ({
  chain: selectChain('testnet'),
  reader: fakeReader(),
  deployed: false,
  client: /** @type {any} */ ({}),
  gateway: null,
  operators: [],
  crypto: null,
  readProfile: async () => null,
  ...services,
});
