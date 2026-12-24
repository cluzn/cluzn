// Reads a sign-in message (EIP-4361) and refuses every one that our own page would not have written.
import { createSiweMessage, parseSiweMessage } from 'viem/siwe';
import { SIGN_IN_STATEMENT } from '../../src/config/sign-in.js';
import { HttpError } from '../errors.js';

export const NONCE_SECONDS = 5 * 60;
/** The times in the message come from our own clock. This is only for servers that differ a little. */
const DRIFT = 60_000;

/** @param {string} message */
const refuse = (message) => new HttpError(401, 'sign_in_refused', message);

/**
 * @param {string} text
 * @param {{ origin: string, chainId: number, now?: number }} expected origin: the page the request came from
 * @returns {{ address: `0x${string}`, nonce: string }}
 */
export function readSignIn(text, { origin, chainId, now = Date.now() }) {
  const message = /** @type {import('viem/siwe').SiweMessage} */ (parseSiweMessage(text));
  const { address, domain, uri, nonce, issuedAt, expirationTime } = message;
  if (!address || !domain || !uri || !nonce || !issuedAt || !expirationTime) {
    throw new HttpError(400, 'bad_message', 'This is not a sign-in message we can read.');
  }
  if (domain !== new URL(origin).host || uri !== origin) {
    throw refuse('The message was written for another site. Do not sign it again.');
  }
  if (message.chainId !== chainId) throw refuse('The message is for another network.');
  if (!(expirationTime.getTime() > now)) {
    throw refuse('The sign-in request has expired. Try again.');
  }
  if (
    !(issuedAt.getTime() <= now + DRIFT) ||
    !(expirationTime.getTime() - issuedAt.getTime() <= NONCE_SECONDS * 1000)
  ) {
    throw refuse('The times in the message are not right. Try again.');
  }

  // Written again from its parts, it has to be the same text. So nothing can hide in fields that
  // nobody looked at.
  const ours = write({ address, origin, chainId, nonce, issuedAt, expirationTime });
  if (ours !== text) throw refuse('The message is not the one Cluzn asks for.');
  return { address, nonce };
}

/** @param {{ address: `0x${string}`, origin: string, chainId: number, nonce: string, issuedAt: Date, expirationTime: Date }} parts */
function write({ origin, ...parts }) {
  try {
    return createSiweMessage({
      ...parts,
      domain: new URL(origin).host,
      uri: origin,
      version: '1',
      statement: SIGN_IN_STATEMENT,
    });
  } catch {
    // An address with a wrong checksum, for example. No text is the same as this one.
    return null;
  }
}
