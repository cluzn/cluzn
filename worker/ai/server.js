// The door in front of the model. It lets in only what the API signed, only one question at a time, and
// only to the model that is configured. Whoever finds the address can do nothing with it.
import { createServer } from 'node:http';
import { z } from 'zod';
import { createVerifier } from '../../server/ai/signature.js';
import { BEAT, LIMITS } from './config.js';
import { OllamaError } from './ollama.js';
import { createQueue } from './queue.js';

/** @typedef {Record<keyof typeof LIMITS, number>} Limits */

const call = z.object({
  function: z.object({
    name: z.string().max(80),
    arguments: z.record(z.string(), z.unknown()),
  }),
});
/** Anything else, such as another model or other options, is refused. */
const chatShape = (/** @type {Limits} */ limits) =>
  z.strictObject({
    messages: z
      .array(
        z.strictObject({
          role: z.enum(['system', 'user', 'assistant', 'tool']),
          content: z.string(),
          tool_calls: z.array(call).max(20).optional(),
          tool_name: z.string().max(80).optional(),
        }),
      )
      .min(1)
      .max(limits.messages),
    tools: z.array(z.record(z.string(), z.unknown())).max(20),
    // Who asks, as the API tells them apart. It is part of what the API signed.
    visitor: z.string().max(64).optional(),
  });

/** @param {import('node:http').IncomingMessage} request @param {number} most @returns {Promise<string | null>} null: too much */
async function readBody(request, most) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > most) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * @param {object} options
 * @param {string} options.secret
 * @param {import('./ollama.js').Ollama} options.ollama
 * @param {Limits} [options.limits]
 * @param {() => number} [options.clock]
 * @param {(line: string) => void} [options.log]
 */
export function createAiGateway({
  secret,
  ollama,
  limits = LIMITS,
  clock = Date.now,
  log = console.warn,
}) {
  const verify = createVerifier(secret, clock);
  const queue = createQueue(limits.queue);
  const shape = chatShape(limits);
  /** Questions of each visitor that wait or run. @type {Map<string, number>} */
  const open = new Map();
  /** The model has read what comes before every question. Before that the first answer would take minutes. */
  let warm = false;

  /** @param {import('node:http').ServerResponse} response @param {number} status @param {object} data */
  const answer = (response, status, data) => {
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    response.end(JSON.stringify(data));
  };

  /** @param {import('node:http').ServerResponse} response */
  const health = async (response) => {
    const state = await ollama.look();
    answer(response, 200, {
      ok: state === 'ready' && warm,
      state: state !== 'ready' ? 'offline' : warm ? 'ready' : 'starting',
      model: ollama.model,
      waiting: queue.waiting(),
    });
  };

  /** @param {import('node:http').ServerResponse} response @param {string} body */
  const chat = async (response, body) => {
    let request;
    try {
      request = shape.parse(JSON.parse(body));
    } catch {
      return answer(response, 400, { error: 'invalid' });
    }
    const { visitor = '', ...round } = request;
    const own = open.get(visitor) ?? 0;
    if (visitor !== '' && own >= limits.each) return answer(response, 429, { error: 'yours' });
    if (queue.isFull()) return answer(response, 503, { error: 'busy' });
    open.set(visitor, own + 1);
    const gone = new AbortController();
    response.on('close', () => gone.abort());
    response.writeHead(200, {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    });
    const write = (/** @type {object} */ data) => {
      if (!response.writableEnded) response.write(`${JSON.stringify(data)}\n`);
    };
    write({});
    const beat = setInterval(() => write({}), BEAT);
    /** @type {AbortSignal | undefined} */
    let limit;
    try {
      await queue.run(
        async () => {
          // The time counts from here and not from the queue.
          limit = AbortSignal.timeout(limits.time);
          const signal = AbortSignal.any([gone.signal, limit]);
          for await (const { message, done } of ollama.chat(round, signal)) {
            // Only what the API needs. How fast this computer is stays here.
            write({ message, done: done === true });
          }
          warm = true;
        },
        { signal: gone.signal, moved: (place) => write({ queue: place }) },
      );
    } catch (error) {
      if (gone.signal.aborted) return;
      const code = limit?.aborted
        ? 'timeout'
        : error instanceof OllamaError
          ? error.code
          : 'broken';
      log(`Assistant: ${code}. ${/** @type {Error} */ (error).message}`);
      write({ error: code });
    } finally {
      clearInterval(beat);
      const left = (open.get(visitor) ?? 1) - 1;
      if (left > 0) open.set(visitor, left);
      else open.delete(visitor);
    }
    response.end();
  };

  const server = createServer(async (request, response) => {
    try {
      const { method, url } = request;
      const isChat = method === 'POST' && url === '/chat';
      if (!isChat && !(method === 'GET' && url === '/health')) {
        return answer(response, 404, { error: 'not_found' });
      }
      const body = await readBody(request, isChat ? limits.body : 0);
      if (body === null) {
        response.setHeader('connection', 'close');
        return answer(response, 413, { error: 'too_large' });
      }
      if (!verify(request.headers, body)) return answer(response, 401, { error: 'not_signed' });
      return isChat ? await chat(response, body) : await health(response);
    } catch (error) {
      log(`Assistant: a request could not be answered. ${/** @type {Error} */ (error).name}`);
      if (!response.headersSent) answer(response, 500, { error: 'broken' });
      else response.end();
    }
  });
  // Nobody may hold a connection open by sending slowly.
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  return {
    server,

    /** Keeps the model in memory. A round that runs does that by itself. */
    async stay() {
      if (!queue.isBusy()) await ollama.stay();
    },

    /** Ollama was away and has to read everything again. */
    forget() {
      warm = false;
    },

    /**
     * Lets the model read what comes before every question. There is no time limit, because this is
     * the part that takes long on a computer without a graphics card.
     *
     * @param {{ messages: object[], tools: object[] }} request
     * @param {AbortSignal} signal
     */
    warmUp: (request, signal) =>
      queue.run(
        async () => {
          const pieces = ollama.chat({ ...request, most: 1 }, signal);
          while (!(await pieces.next()).done);
          warm = true;
        },
        { signal },
      ),
  };
}
