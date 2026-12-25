// Encrypts single fields before they reach the database (AES-256-GCM with FIELD_KEY). What a text
// belongs to is part of the seal, so it cannot be moved to another row.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const METHOD = 'aes-256-gcm';
const NONCE = 12;
const SEAL = 16;

/** @param {string} key 64 hex characters */
export function createFieldCrypto(key) {
  const secret = Buffer.from(key, 'hex');
  if (secret.length !== 32) throw new Error('FIELD_KEY must be 64 hex characters');
  return {
    /** @param {unknown} value @param {string} place for example "machine:5" @returns {string} hex */
    seal(value, place) {
      const nonce = randomBytes(NONCE);
      const cipher = createCipheriv(METHOD, secret, nonce).setAAD(Buffer.from(place));
      const text = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), text]).toString('hex');
    },
    /** @param {string} sealed hex @param {string} place @returns {any} throws when anything was changed */
    open(sealed, place) {
      const bytes = Buffer.from(sealed, 'hex');
      const decipher = createDecipheriv(METHOD, secret, bytes.subarray(0, NONCE))
        .setAAD(Buffer.from(place))
        .setAuthTag(bytes.subarray(NONCE, NONCE + SEAL));
      const text = Buffer.concat([decipher.update(bytes.subarray(NONCE + SEAL)), decipher.final()]);
      return JSON.parse(text.toString('utf8'));
    },
  };
}
/** @typedef {ReturnType<typeof createFieldCrypto>} FieldCrypto */
