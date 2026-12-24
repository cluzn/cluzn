import { describe, expect, it, vi } from 'vitest';
import { apiShape, readEnv, reportEnv, workerShape } from '../../server/env.js';

const WALLET = `0x${'a'.repeat(40)}`;
const complete = {
  VITE_CHAIN: 'testnet',
  VITE_SITE_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://cluzn_app:pass@host/db',
  SESSION_SECRET: 'a'.repeat(64),
  FIELD_KEY: 'b'.repeat(64),
  RPC_URL: 'https://rpc.example.com/key',
  AI_GATEWAY_URL: 'http://127.0.0.1:8787',
  AI_GATEWAY_SECRET: 'c'.repeat(64),
  ADMIN_WALLETS: `${WALLET}, ${WALLET}`,
};

describe('readEnv', () => {
  it('accepts a complete environment and splits the wallets', () => {
    const { values, missing, invalid } = readEnv(apiShape, complete);
    expect({ missing, invalid }).toEqual({ missing: [], invalid: [] });
    expect(values.ADMIN_WALLETS).toEqual([WALLET, WALLET]);
  });

  it('treats an empty value as missing and leaves optional ones out', () => {
    const { missing } = readEnv(apiShape, {
      ...complete,
      DATABASE_URL: '  ',
      RPC_URL_FALLBACK: '',
    });
    expect(missing).toEqual(['DATABASE_URL']);
    expect(readEnv(workerShape, {}).missing).not.toContain('COMPUTE_API_KEY');
  });

  it('does not let the owner of the database run the API or the worker', () => {
    const DATABASE_URL = 'postgresql://neondb_owner:hunter2@host/db';
    for (const shape of [apiShape, workerShape]) {
      const { values, invalid } = readEnv(shape, { ...complete, DATABASE_URL });
      expect(values.DATABASE_URL).toBeUndefined();
      expect(invalid).toEqual([expect.stringMatching(/^DATABASE_URL must .*cluzn_app$/)]);
    }
  });

  it('prints names and rules, never a value', () => {
    // Every setting is filled in with something wrong that must not be repeated.
    const wrong = Object.fromEntries(
      Object.keys(apiShape).map((name) => [name, `hunter2 ${name}!`]),
    );
    const result = readEnv(apiShape, wrong);
    expect(result.invalid).toHaveLength(Object.keys(apiShape).length);
    const print = vi.fn();
    expect(reportEnv('API', { ...result, missing: ['RPC_URL'] }, print)).toBe(false);
    const text = print.mock.calls.flat().join('\n');
    expect(text).toContain('API: RPC_URL is missing');
    expect(text).toContain('SESSION_SECRET must be 64 hex characters');
    expect(text).not.toContain('hunter2');
  });
});
