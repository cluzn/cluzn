import { createSiweMessage } from 'viem/siwe';
import { describe, expect, it } from 'vitest';
import { sessionCookie } from '../../server/auth/cookie.js';
import { readSignIn } from '../../server/auth/message.js';
import { SIGN_IN_STATEMENT } from '../../src/config/sign-in.js';

const ORIGIN = 'https://cluzn.example';
const NOW = Date.UTC(2026, 11, 24, 12);
const EXPECTED = { origin: ORIGIN, chainId: 46630, now: NOW };
const ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

/** @param {Partial<import('viem/siwe').SiweMessage>} [change] */
const message = (change = {}) =>
  createSiweMessage({
    address: ADDRESS,
    chainId: 46630,
    domain: 'cluzn.example',
    uri: ORIGIN,
    version: '1',
    statement: SIGN_IN_STATEMENT,
    nonce: 'ab'.repeat(16),
    issuedAt: new Date(NOW - 10_000),
    expirationTime: new Date(NOW + 290_000),
    ...change,
  });

describe('a sign-in message', () => {
  it('is read when our own page wrote it', () => {
    expect(readSignIn(message(), EXPECTED)).toEqual({ address: ADDRESS, nonce: 'ab'.repeat(16) });
    const local = { ...EXPECTED, origin: 'http://localhost:5173' };
    const text = message({ domain: 'localhost:5173', uri: 'http://localhost:5173' });
    expect(readSignIn(text, local).address).toBe(ADDRESS);
  });

  it.each([
    ['another domain', { domain: 'evil.example' }, /another site/],
    ['a longer domain', { domain: 'cluzn.example.evil.com' }, /another site/],
    ['another uri', { uri: 'https://evil.example' }, /another site/],
    ['another path', { uri: `${ORIGIN}/x` }, /another site/],
    ['another chain', { chainId: 1 }, /another network/],
    ['a time that is over', { expirationTime: new Date(NOW - 1) }, /expired/],
    ['a start in the future', { issuedAt: new Date(NOW + 120_000) }, /times/],
    ['a time that is too long', { expirationTime: new Date(NOW + 3_600_000) }, /times/],
    ['another statement', { statement: 'Give me everything.' }, /not the one/],
    ['resources', { resources: ['https://evil.example/x'] }, /not the one/],
    ['a request id', { requestId: 'x' }, /not the one/],
    ['a start time', { notBefore: new Date(NOW) }, /not the one/],
    ['a scheme', { scheme: 'https' }, /not the one/],
  ])('is refused with %s', (_name, change, reason) => {
    expect(() => readSignIn(message(change), EXPECTED)).toThrow(reason);
  });

  it.each([
    ['something else', 'hello'],
    ['no end', message().replace(/\nExpiration Time: .*/, '')],
    ['a line after the end', `${message()}\nI also agree to more`],
    ['a date that is none', message().replace(/Issued At: .*/, 'Issued At: yesterday')],
    ['a wrong checksum', message().replace('0xf39F', '0xF39F')],
  ])('is refused when it is %s', (_name, text) => {
    expect(() => readSignIn(text, EXPECTED)).toThrow();
  });
});

describe('the cookie', () => {
  const token = 'a'.repeat(43);
  /** @param {string} cookie */
  const ask = (cookie) => new Request(ORIGIN, { headers: { cookie } });

  it('has every protection on https', () => {
    expect(sessionCookie(true).write(token)).toBe(
      `__Host-cluzn=${token}; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax; Secure`,
    );
    expect(sessionCookie(true).clear()).toMatch(/^__Host-cluzn=; Max-Age=0; .*Secure$/);
  });

  it('has another name on http, and is not taken for the safe one', () => {
    const local = sessionCookie(false);
    expect(local.write(token)).toBe(
      `cluzn-local=${token}; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax`,
    );
    expect(sessionCookie(true).read(ask(`cluzn-local=${token}`))).toBeNull();
    expect(local.read(ask(`a=b; cluzn-local=${token}; c=d`))).toBe(token);
  });

  it('ignores what cannot be a token', () => {
    const { read } = sessionCookie(true);
    expect(read(new Request(ORIGIN))).toBeNull();
    for (const bad of ['', 'x', `${token}a`, `${token.slice(1)}'`]) {
      expect(read(ask(`__Host-cluzn=${bad}`))).toBeNull();
    }
  });
});
