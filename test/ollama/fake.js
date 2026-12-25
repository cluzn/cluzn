// A gateway like the real one in front of an Ollama that only plays what a test hands it. The streams in
// the .ndjson files next to this were recorded from qwen3:8b.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createGateway } from '../../server/ai/gateway.js';
import { createOllama } from '../../worker/ai/ollama.js';
import { LIMITS } from '../../worker/ai/config.js';
import { createAiGateway } from '../../worker/ai/server.js';

export const SECRET = 'ab'.repeat(32);
export const MODEL = 'qwen3:8b';

/** @param {string} name */
export const recorded = (name) =>
  readFileSync(new URL(`./${name}.ndjson`, import.meta.url), 'utf8')
    .trim()
    .split('\n');

const line = (/** @type {object} */ message, done = false) =>
  JSON.stringify({ model: MODEL, message: { role: 'assistant', content: '', ...message }, done });
const END = line({}, true);

/** Words one by one, the way they arrive. @param {string} text */
export const says = (text) => [
  ...(text.match(/\s*\S+/g) ?? []).map((content) => line({ content })),
  END,
];
/** @param {...[string, object]} calls */
export const asks = (...calls) => [
  line({ tool_calls: calls.map(([name, input]) => ({ function: { name, arguments: input } })) }),
  END,
];
/** A stream that breaks off. @param {string[]} lines */
export const broken = (lines) => lines.slice(0, -1);
/** A stream that starts and never goes on. */
export const silent = () => null;

/** @param {import('node:http').Server} server @returns {Promise<string>} */
export const listen = (server) =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}`);
    });
  });

/**
 * @param {(string[] | null | ((request: any) => string[]))[]} rounds one for each time the model is asked.
 *   The last one is played again and again.
 * @param {Partial<import('../../worker/ai/server.js').Limits>} [limits]
 */
export async function startFake(rounds, limits = {}) {
  /** @type {any[]} what Ollama was asked */
  const seen = [];
  const ollama = createServer(async (request, response) => {
    if (request.url === '/api/tags') {
      return void response.end(JSON.stringify({ models: [{ name: MODEL }] }));
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const round = rounds[Math.min(seen.length, rounds.length - 1)];
    seen.push(body);
    const lines = typeof round === 'function' ? round(body) : round;
    response.flushHeaders();
    if (lines === null) return;
    // In pieces that do not end where a line ends.
    const text = Buffer.from(`${lines.join('\n')}\n`);
    for (let at = 0; at < text.length; at += 97) response.write(text.subarray(at, at + 97));
    response.end();
  });
  const door = createAiGateway({
    secret: SECRET,
    ollama: createOllama({ url: await listen(ollama), model: MODEL }),
    limits: { ...LIMITS, ...limits },
    log: () => {},
  });
  const url = await listen(door.server);
  return {
    seen,
    url,
    door,
    gateway: createGateway({ url, secret: SECRET }),
    stop() {
      for (const server of [door.server, ollama]) {
        server.close();
        server.closeAllConnections();
      }
    },
  };
}
