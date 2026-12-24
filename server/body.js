import { HttpError } from './errors.js';

export const BODY_LIMIT = 64 * 1024;

const tooLarge = () =>
  new HttpError(413, 'body_too_large', 'The request body is larger than 64 KB.');

/**
 * Reads a JSON body and stops as soon as it passes the limit. The announced length is only a first
 * check, because it can be missing or wrong.
 *
 * @param {Request} request
 * @returns {Promise<unknown>}
 */
export async function readJson(request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') {
    throw new HttpError(415, 'unsupported_media_type', 'Send the body as application/json.');
  }
  if (Number(request.headers.get('content-length')) > BODY_LIMIT) throw tooLarge();

  /** @type {Uint8Array[]} */
  const chunks = [];
  let size = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_LIMIT) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
}
