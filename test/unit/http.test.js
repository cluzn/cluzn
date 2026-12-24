import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../src/lib/http.js';

/** @param {unknown} data @param {number} [status] */
const answer = (data, status = 200) => new Response(JSON.stringify(data), { status });

/** @param {...(() => Response | Promise<Response>)} answers */
function stubFetch(...answers) {
  const fake = vi.fn(async (/** @type {string} */ _path, /** @type {RequestInit} */ _init) => {
    const next = answers.shift();
    if (!next) throw new Error('One request too many');
    return next();
  });
  vi.stubGlobal('fetch', fake);
  return fake;
}
const offline = () => Promise.reject(new TypeError('fetch failed'));
const never = (/** @type {string} */ _path, /** @type {RequestInit} */ { signal }) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason));
  });

afterEach(() => vi.unstubAllGlobals());

describe('api', () => {
  it('sends and reads JSON, with BigInt as text', async () => {
    const fake = stubFetch(() => answer({ ok: true }));
    expect(await api('/api/x', { method: 'POST', body: { amount: 5n } })).toEqual({ ok: true });
    expect(fake.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"amount":"5"}' });
  });

  it('turns a server error into a typed one', async () => {
    const error = { code: 'nope', message: 'Not today.', requestId: 'r1' };
    stubFetch(() => answer({ error }, 400));
    await expect(api('/api/x')).rejects.toMatchObject({ name: 'ApiError', status: 400, ...error });
  });

  it('handles an answer that is not JSON', async () => {
    stubFetch(() => new Response('<html>', { status: 500 }));
    await expect(api('/api/x')).rejects.toMatchObject({ status: 500, code: 'bad_response' });
  });

  it('repeats a GET once after a passing failure', async () => {
    const fake = stubFetch(offline, () => answer({ time: 1 }));
    expect(await api('/api/x')).toEqual({ time: 1 });
    expect(fake).toHaveBeenCalledTimes(2);
  });

  it('gives up after one repeat', async () => {
    const fake = stubFetch(() => answer({}, 503), offline);
    await expect(api('/api/x')).rejects.toMatchObject({ code: 'network' });
    expect(fake).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a POST', { method: 'POST', body: {} }, offline],
    ['a GET that was refused', {}, () => answer({}, 404)],
  ])('does not repeat %s', async (_name, options, reply) => {
    const fake = stubFetch(reply);
    await expect(api('/api/x', options)).rejects.toMatchObject({ name: 'ApiError' });
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it('stops at the time limit and when the caller cancels', async () => {
    vi.stubGlobal('fetch', vi.fn(never));
    await expect(api('/api/x', { timeout: 20 })).rejects.toMatchObject({ code: 'timeout' });
    const caller = new AbortController();
    const pending = api('/api/x', { signal: caller.signal });
    caller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['https://example.com/x', '//example.com/x', '/\\example.com', 'api/x'])(
    'refuses to call %j',
    async (path) => {
      const fake = stubFetch();
      await expect(api(path)).rejects.toThrow(TypeError);
      expect(fake).not.toHaveBeenCalled();
    },
  );
});
