// The only file that talks to Ollama.
import { readLines } from '../../server/ai/lines.js';
import { OPTIONS } from './config.js';

const SHORT = 5_000;
/** How long the model stays in memory without a sign of us. Loading takes longer than an answer, so the
 * worker asks for it again every minute. When the worker was ended by force, the memory comes back. */
const KEEP = '10m';

export class OllamaError extends Error {
  /** @param {'offline' | 'broken'} code @param {string} detail for the window of the worker */
  constructor(code, detail) {
    super(detail);
    this.name = 'OllamaError';
    this.code = code;
  }
}

/** @param {{ url: string, model: string, fetch?: typeof fetch }} options */
export function createOllama({ url, model, fetch: send = fetch }) {
  const base = url.replace(/\/+$/, '');

  /** @param {string} path @param {object} body @param {AbortSignal} signal */
  const post = async (path, body, signal) => {
    let response;
    try {
      response = await send(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw new OllamaError(
        'offline',
        `Ollama does not answer: ${/** @type {Error} */ (error).name}`,
      );
    }
    if (response.ok) return response;
    const text = (await response.text().catch(() => '')).slice(0, 200);
    throw new OllamaError('broken', `Ollama answered ${response.status}: ${text}`);
  };

  return {
    model,

    /** Whether Ollama runs and has the model. @returns {Promise<'ready' | 'missing' | 'offline'>} */
    async look() {
      try {
        const response = await send(`${base}/api/tags`, { signal: AbortSignal.timeout(SHORT) });
        const { models = [] } = /** @type {any} */ (await response.json());
        const names = models.map((/** @type {any} */ item) => item.name);
        return names.includes(model) || names.includes(`${model}:latest`) ? 'ready' : 'missing';
      } catch {
        return 'offline';
      }
    },

    /**
     * One round of the model, as the lines of Ollama.
     *
     * @param {{ messages: object[], tools: object[], most?: number }} request most: tokens
     * @param {AbortSignal} signal
     */
    async *chat({ messages, tools, most }, signal) {
      const response = await post(
        '/api/chat',
        {
          model,
          messages,
          tools,
          stream: true,
          // Thinking takes minutes without a graphics card, and the checks do not depend on it.
          think: false,
          keep_alive: KEEP,
          options: most ? { ...OPTIONS, num_predict: most } : OPTIONS,
        },
        signal,
      );
      if (!response.body) throw new OllamaError('broken', 'Ollama sent no answer.');
      try {
        for await (const line of readLines(/** @type {any} */ (response.body))) {
          const data = JSON.parse(line);
          if (data.error) throw new OllamaError('broken', String(data.error).slice(0, 200));
          yield data;
        }
      } catch (error) {
        if (error instanceof OllamaError) throw error;
        if (signal.aborted) throw signal.reason;
        throw new OllamaError('broken', 'The answer of Ollama stopped or could not be read.');
      }
    },

    /** Asks for more time in memory. Without messages the model does nothing. The options have to be the
     * same as in a round, or Ollama loads the model again with others. */
    async stay() {
      await post(
        '/api/chat',
        { model, messages: [], keep_alive: KEEP, options: OPTIONS },
        AbortSignal.timeout(SHORT),
      );
    },

    /** Gives the memory of the computer back. */
    async unload() {
      await post('/api/chat', { model, messages: [], keep_alive: 0 }, AbortSignal.timeout(SHORT));
    },
  };
}
/** @typedef {ReturnType<typeof createOllama>} Ollama */
