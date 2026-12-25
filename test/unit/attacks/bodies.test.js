// Requests that are only made to keep the server busy.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BODY_TIME, readJson } from '../../../server/body.js';

afterEach(() => vi.useRealTimers());

/** @param {ReadableStream} body */
const request = (body) =>
  new Request('https://cluzn.example/api/thing', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    .../** @type {object} */ ({ duplex: 'half' }),
  });

describe('a slow sender', () => {
  it('is sent away, also when a byte arrives every second', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    /** @type {ReturnType<typeof setInterval>} */
    let drip;
    const body = new ReadableStream({
      start(controller) {
        drip = setInterval(() => controller.enqueue(new Uint8Array([32])), 1_000);
      },
      cancel() {
        clearInterval(drip);
        cancel();
      },
    });
    const answer = expect(readJson(request(body))).rejects.toMatchObject({
      status: 408,
      code: 'body_too_slow',
    });
    await vi.advanceTimersByTimeAsync(BODY_TIME + 1);
    await answer;
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('leaves no clock behind when the body was read', async () => {
    vi.useFakeTimers();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"a":1}'));
        controller.close();
      },
    });
    expect(await readJson(request(body))).toEqual({ a: 1 });
    expect(vi.getTimerCount()).toBe(0);
  });
});
