// Server-sent events: one answer that arrives in pieces.

/** A sign of life in between, or something on the way closes a quiet connection. */
const BEAT = 15_000;

/**
 * @param {(signal: AbortSignal) => AsyncIterable<{ type: string }>} produce its events. The signal says that
 *   nobody listens any more.
 * @param {AbortSignal} asked the signal of the request
 */
export function eventStream(produce, asked) {
  const encoder = new TextEncoder();
  const gone = new AbortController();
  const signal = AbortSignal.any([asked, gone.signal]);
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let beat;
  const body = new ReadableStream({
    async start(controller) {
      const write = (/** @type {string} */ text) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(text));
      };
      beat = setInterval(() => write(': still here\n\n'), BEAT);
      try {
        for await (const { type, ...data } of produce(signal)) {
          write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
        }
        if (!signal.aborted) controller.close();
      } catch (error) {
        // produce() tells its own failures. What arrives here is that nobody listens any more.
        if (!signal.aborted) controller.error(error);
      } finally {
        clearInterval(beat);
      }
    },
    cancel() {
      clearInterval(beat);
      gone.abort();
    },
  });
  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
