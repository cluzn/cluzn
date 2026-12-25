// How the API proves to the gateway that a request is its own. Both sides use this file.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Milliseconds. An older request is worthless, so a copied one cannot be used later. */
export const MAX_AGE = 60_000;
const HEADERS = /** @type {const} */ ({
  time: 'x-cluzn-time',
  nonce: 'x-cluzn-nonce',
  signature: 'x-cluzn-signature',
});

/** @param {string} secret @param {string} time @param {string} nonce @param {string} body */
const mac = (secret, time, nonce, body) =>
  createHmac('sha256', Buffer.from(secret, 'hex')).update(`${time}.${nonce}.${body}`).digest();

/** @param {string} secret 64 hex characters @param {string} body @param {number} [now] */
export function sign(secret, body, now = Date.now()) {
  const time = String(now);
  const nonce = randomBytes(16).toString('hex');
  return {
    [HEADERS.time]: time,
    [HEADERS.nonce]: nonce,
    [HEADERS.signature]: mac(secret, time, nonce, body).toString('hex'),
  };
}

/** Remembers which requests were already here. @param {string} secret @param {() => number} [clock] */
export function createVerifier(secret, clock = Date.now) {
  /** When each nonce can be forgotten. Only real requests get in, so nobody can fill it up.
   * @type {Map<string, number>} */
  const seen = new Map();
  // What was here before the start is not remembered, so nothing that was signed before it counts.
  const start = clock();
  /**
   * @param {Record<string, string | string[] | undefined>} headers
   * @param {string} body
   * @returns {boolean}
   */
  return function verify(headers, body) {
    const [time, nonce, signature] = [HEADERS.time, HEADERS.nonce, HEADERS.signature].map((name) =>
      String(headers[name] ?? ''),
    );
    if (!/^\d{1,16}$/.test(time) || !/^[0-9a-f]{32}$/.test(nonce)) return false;
    if (!/^[0-9a-f]{64}$/.test(signature)) return false;
    const now = clock();
    if (Math.abs(now - Number(time)) > MAX_AGE || Number(time) < start) return false;
    if (!timingSafeEqual(Buffer.from(signature, 'hex'), mac(secret, time, nonce, body)))
      return false;
    for (const [old, until] of seen) if (until < now) seen.delete(old);
    if (seen.has(nonce)) return false;
    seen.set(nonce, Number(time) + MAX_AGE);
    return true;
  };
}
