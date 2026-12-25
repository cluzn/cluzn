// Keys for programs. A key can read and prepare, and nothing it reaches can move money. Like a session it
// is only known here by its hash, so a copy of the database opens nothing.
import { newToken, sha256 } from './auth/cookie.js';
import { HttpError } from './errors.js';
import { findKey } from './repo/keys.js';

export const SCOPES = /** @type {const} */ (['read', 'prepare']);
/** @typedef {typeof SCOPES[number]} Scope */
/** @typedef {{ id: string, scopes: string[] }} Key */

const START = 'clz_';
const KEY = /^clz_[\w-]{43}$/;
/** So much of a key stays readable, so that its owner can tell two apart. */
const SHOWN = START.length + 6;

export function createKey() {
  const secret = START + newToken();
  return { secret, prefix: secret.slice(0, SHOWN), hash: sha256(secret) };
}

/**
 * @param {Request} request
 * @param {import('./db.js').Sql} sql
 * @returns {Promise<Key | null>} null without a key. A wrong one is refused, so that nobody believes it works
 */
export async function readKey(request, sql) {
  const header = request.headers.get('authorization');
  if (header === null) return null;
  const secret = header.replace(/^bearer\s+/i, '').trim();
  const key = KEY.test(secret) ? await findKey(sql, sha256(secret)) : null;
  if (!key) {
    throw new HttpError(401, 'wrong_key', 'This API key does not exist or was revoked.', {
      'www-authenticate': 'Bearer',
    });
  }
  return key;
}

/** @param {string} tool @returns {Scope} */
export const scopeFor = (tool) => (tool === 'cluzn_prepare_transaction' ? 'prepare' : 'read');
