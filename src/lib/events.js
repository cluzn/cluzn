// Reads an answer that arrives in pieces (server-sent events). EventSource cannot send a question along.
import { ApiError, readAnswer } from './http.js';

/** The server gives a sign of life every 15 seconds. After this long the connection is gone. */
const SILENCE = 45_000;

/**
 * Cuts the text of a stream into its events.
 *
 * @param {AsyncIterable<string>} pieces
 * @returns {AsyncGenerator<any>} the data of each event, with its name as "type"
 */
export async function* readEvents(pieces) {
  let rest = '';
  for await (const piece of pieces) {
    rest += piece;
    const blocks = rest.split('\n\n');
    rest = blocks.pop() ?? '';
    for (const block of blocks) {
      let type = '';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) type = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (type !== '') yield { ...JSON.parse(data), type };
    }
  }
}

/**
 * @param {string} path of our own API
 * @param {object} body
 * @param {AbortSignal} signal
 */
export async function* postForEvents(path, body, signal) {
  const quiet = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => quiet.abort(), SILENCE);
  };
  alive();
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { accept: 'text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, quiet.signal]),
    });
    if (!response.ok) await readAnswer(response);
    if (!response.body) throw new ApiError(0, 'bad_response', 'The server sent no answer.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    // Not every browser can loop over a stream by itself.
    const pieces = (async function* () {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        alive();
        yield decoder.decode(value, { stream: true });
      }
    })();
    yield* readEvents(pieces);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal.aborted) throw new ApiError(0, 'aborted', 'You stopped this answer.');
    if (quiet.signal.aborted) {
      throw new ApiError(0, 'timeout', 'The connection went silent. Please ask again.');
    }
    if (error instanceof SyntaxError) {
      throw new ApiError(0, 'bad_response', 'The server sent an answer we cannot read.');
    }
    throw new ApiError(0, 'network', 'We could not reach the server. Check your connection.');
  } finally {
    clearTimeout(timer);
  }
}
