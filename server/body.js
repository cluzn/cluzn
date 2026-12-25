import { HttpError } from './errors.js';

export const BODY_LIMIT = 64 * 1024;
/** Milliseconds for the whole body. Whoever sends one byte a second must not hold a place for hours. */
export const BODY_TIME = 10_000;

const tooLarge = () =>
  new HttpError(413, 'body_too_large', 'The request body is larger than 64 KB.');

const tooSlow = () =>
  new HttpError(408, 'body_too_slow', 'The request body did not arrive in time.');

/**
 * Reads a JSON body and stops as soon as it passes the limit. The announced length is only a first
 * check, because it can be missing or wrong.
 *
 * @param {Request} request
 * @param {number} [time] milliseconds
 * @returns {Promise<unknown>}
 */
export async function readJson(request, time = BODY_TIME) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Send the body as application/json.');
  }
  if (Number(request.headers.get('content-length')) > BODY_LIMIT) throw tooLarge();

  /** @type {Uint8Array[]} */
  const chunks = [];
  let size = 0;
  const reader = request.body?.getReader();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<never>} */
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(tooSlow()), time);
  });
  try {
    while (reader) {
      const { done, value } = await Promise.race([reader.read(), late]);
      if (done) break;
      size += value.byteLength;
      if (size > BODY_LIMIT) throw tooLarge();
      chunks.push(value);
    }
  } catch (error) {
    // Not waited for: a sender that is silent does not hear about it either.
    void reader?.cancel().catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
}
