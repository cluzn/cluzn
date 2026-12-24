// The session lives in a cookie that scripts cannot read. The database only knows its hash, so a copy
// of the database signs nobody in.
import { createHash, randomBytes } from 'node:crypto';

export const SESSION_SECONDS = 7 * 24 * 60 * 60;

/** @param {string} text */
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export const newToken = () => randomBytes(32).toString('base64url');
const TOKEN = /^[\w-]{43}$/;

/**
 * Browsers accept the __Host- prefix only over https, and then refuse the cookie from any other host
 * or path. Plain http is only there for local development.
 *
 * @param {boolean} secure
 */
export function sessionCookie(secure) {
  const name = secure ? '__Host-cluzn' : 'cluzn-local';
  const rules = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  return {
    /** @param {Request} request @returns {string | null} the token, if there is one that could be ours */
    read(request) {
      for (const pair of (request.headers.get('cookie') ?? '').split(';')) {
        const at = pair.indexOf('=');
        if (pair.slice(0, at).trim() !== name) continue;
        const token = pair.slice(at + 1).trim();
        return TOKEN.test(token) ? token : null;
      }
      return null;
    },
    /** @param {string} token */
    write: (token) => `${name}=${token}; Max-Age=${SESSION_SECONDS}; ${rules}`,
    clear: () => `${name}=; Max-Age=0; ${rules}`,
  };
}
