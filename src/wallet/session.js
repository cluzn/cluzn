// The browser side of sign-in with Ethereum. The session itself is a cookie that no script can read.
import { SIGN_IN_STATEMENT } from '../config/sign-in.js';
import { api } from '../lib/http.js';

/** @param {string} path @param {object} [body] */
const post = (path, body = {}) => api(path, { method: 'POST', body });

export const session = {
  /** @returns {Promise<string | null>} the address that is signed in */
  whoAmI: async () => (await api('/api/auth/me')).address,

  /**
   * Asks the wallet for a signature. This can take as long as the visitor likes.
   *
   * @param {{ address: `0x${string}`, chainId: number, sign: (message: string) => Promise<string> }} options
   */
  async prove({ address, chainId, sign }) {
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
    return { message, signature: await sign(message) };
  },

  /** Opens the session. @param {{ message: string, signature: string }} proof */
  signIn: (proof) => post('/api/auth/verify', proof),

  signOut: () => post('/api/auth/logout'),
  signOutEverywhere: () => post('/api/auth/logout-all'),
};
