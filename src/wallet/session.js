// The browser side of sign-in with Ethereum. The session itself is a cookie that no script can read.
import { SIGN_IN_STATEMENT } from '../config/sign-in.js';
import { api } from '../lib/http.js';

/** @param {string} path @param {object} [body] */
const post = (path, body = {}) => api(path, { method: 'POST', body });

export const session = {
  /** @returns {Promise<string | null>} the address that is signed in */
  whoAmI: async () => (await api('/api/auth/me')).address,

  /** @param {{ address: `0x${string}`, chainId: number, sign: (message: string) => Promise<string> }} options */
  async signIn({ address, chainId, sign }) {
    const [{ createSiweMessage }, { nonce, issuedAt, expirationTime }] = await Promise.all([
      import('viem/siwe'),
      post('/api/auth/nonce', { address }),
    ]);
    const message = createSiweMessage({
      address,
      chainId,
      nonce,
      domain: location.host,
      uri: location.origin,
      version: '1',
      statement: SIGN_IN_STATEMENT,
      issuedAt: new Date(issuedAt),
      expirationTime: new Date(expirationTime),
    });
    await post('/api/auth/verify', { message, signature: await sign(message) });
  },

  signOut: () => post('/api/auth/logout'),
  signOutEverywhere: () => post('/api/auth/logout-all'),
};
