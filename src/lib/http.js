// Every call to our own API goes through here, so that each one has a time limit and one error shape.

const TIMEOUT = 12_000;
/** A server that is just starting needs about a second. */
const RETRY_DELAYS = [300, 1500];
const RETRY_STATUS = new Set([502, 503, 504]);

export class ApiError extends Error {
  /**
   * @param {number} status 0 when no answer arrived
   * @param {string} code from the server, or network, timeout, aborted, bad_response
   * @param {string} message a sentence that can be shown to the visitor
   * @param {string | null} [requestId]
   */
  constructor(status, code, message, requestId = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

/** @param {number} ms */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {Response} response */
export async function readAnswer(response) {
  const text = await response.text();
  if (response.ok && text === '') return null;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError(
      response.status,
      'bad_response',
      'The server sent an answer we cannot read.',
    );
  }
  if (response.ok) return data;
  const { code, message, requestId } = data?.error ?? {};
  throw new ApiError(
    response.status,
    code ?? 'unknown',
    message ?? 'The server could not do that.',
    requestId ?? null,
  );
}

/**
 * @param {string} path starts with a single slash. Other sites are refused, because cookies go along.
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, timeout?: number }} [options]
 *   timeout covers the whole call, including the two retries that a GET gets.
 * @returns {Promise<any>}
 */
export async function api(path, { method = 'GET', body, signal, timeout = TIMEOUT } = {}) {
  if (!/^\/(?![/\\])/.test(path)) throw new TypeError('api() only calls paths on this site');
  const deadline = AbortSignal.timeout(timeout);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const verb = method.toUpperCase();
  /** @type {Record<string, string>} */
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  // JSON has no BigInt. Amounts travel as strings of base units.
  const payload =
    body === undefined
      ? undefined
      : JSON.stringify(body, (_key, value) => (typeof value === 'bigint' ? `${value}` : value));

  const attempt = async () => {
    try {
      const response = await fetch(path, {
        method: verb,
        headers,
        body: payload,
        signal: combined,
      });
      return await readAnswer(response);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal?.aborted) throw new ApiError(0, 'aborted', 'The request was cancelled.');
      if (deadline.aborted) {
        throw new ApiError(0, 'timeout', 'The server took too long to answer. Try again.');
      }
      throw new ApiError(0, 'network', 'We could not reach the server. Check your connection.');
    }
  };

  // Only reads are repeated. A second POST could do the same thing twice.
  for (const delay of verb === 'GET' ? RETRY_DELAYS : []) {
    try {
      return await attempt();
    } catch (error) {
      const passing =
        error instanceof ApiError && (error.code === 'network' || RETRY_STATUS.has(error.status));
      if (!passing) throw error;
      await wait(delay);
    }
  }
  return attempt();
}
