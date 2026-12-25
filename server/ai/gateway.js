// Talks to the gateway in front of the model (worker/ai). The API never knows where the model runs.
import { readLines } from './lines.js';
import { sign } from './signature.js';

const HEALTH_TIMEOUT = 2_500;
/** The gateway gives a sign of life every 15 seconds. */
const SILENCE = 45_000;

/** @typedef {{ function: { name: string, arguments: Record<string, unknown> } }} Call */
/**
 * @typedef {object} Message
 * @property {'system' | 'user' | 'assistant' | 'tool'} role
 * @property {string} content
 * @property {Call[]} [tool_calls]
 * @property {string} [tool_name]
 */
/**
 * @typedef {{ kind: 'queue', place: number } | { kind: 'thinking' } | { kind: 'text', text: string }
 *   | { kind: 'calls', calls: Call[] }} Piece
 */
/** @typedef {{ state: 'ready' | 'starting' | 'offline', model: string | null }} Health */

export class GatewayError extends Error {
  /** @param {'offline' | 'busy' | 'yours' | 'timeout' | 'broken'} code yours: this visitor already
   *   has as many questions waiting as one may have */
  constructor(code) {
    super(`The gateway: ${code}`);
    this.name = 'GatewayError';
    this.code = code;
  }
}

/** What the gateway may say went wrong. @param {unknown} code */
const known = (code) =>
  code === 'busy' || code === 'yours' || code === 'timeout' || code === 'offline' ? code : 'broken';

/** @param {{ url: string, secret: string, fetch?: typeof fetch }} options */
export function createGateway({ url, secret, fetch: send = fetch }) {
  const base = url.replace(/\/+$/, '');
  return {
    /** @returns {Promise<Health>} never throws */
    async health() {
      try {
        const response = await send(`${base}/health`, {
          headers: sign(secret, ''),
          signal: AbortSignal.timeout(HEALTH_TIMEOUT),
          redirect: 'error',
        });
        if (!response.ok) return { state: 'offline', model: null };
        const { state, model } = /** @type {any} */ (await response.json());
        if (state !== 'ready' && state !== 'starting') return { state: 'offline', model: null };
        return { state, model: typeof model === 'string' ? model : null };
      } catch {
        // Nobody there, and that is the whole answer.
        return { state: 'offline', model: null };
      }
    },

    /**
     * @param {{ messages: Message[], tools: object[], visitor?: string }} request
     * @param {AbortSignal} [signal]
     * @returns {AsyncGenerator<Piece>}
     */
    async *chat(request, signal) {
      const body = JSON.stringify(request);
      const quiet = new AbortController();
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      const alive = () => {
        clearTimeout(timer);
        timer = setTimeout(() => quiet.abort(), SILENCE);
      };
      alive();
      try {
        const response = await send(`${base}/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...sign(secret, body) },
          body,
          signal: signal ? AbortSignal.any([signal, quiet.signal]) : quiet.signal,
          redirect: 'error',
        });
        if (!response.ok || !response.body) {
          const answer = /** @type {any} */ (await response.json().catch(() => null));
          throw new GatewayError(known(answer?.error));
        }
        let finished = false;
        for await (const line of readLines(/** @type {any} */ (response.body))) {
          alive();
          const data = JSON.parse(line);
          if (data.error) throw new GatewayError(known(data.error));
          if (typeof data.queue === 'number') yield { kind: 'queue', place: data.queue };
          const { thinking, content, tool_calls: calls } = data.message ?? {};
          if (thinking) yield { kind: 'thinking' };
          if (content) yield { kind: 'text', text: String(content) };
          if (Array.isArray(calls) && calls.length > 0) yield { kind: 'calls', calls };
          if (data.done) finished = true;
        }
        // A stream that just stops has lost its end, and half an answer can say the opposite.
        if (!finished) throw new GatewayError('broken');
      } catch (error) {
        if (error instanceof GatewayError) throw error;
        if (signal?.aborted) throw signal.reason;
        if (quiet.signal.aborted) throw new GatewayError('timeout');
        throw new GatewayError(error instanceof SyntaxError ? 'broken' : 'offline');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
/** @typedef {ReturnType<typeof createGateway>} Gateway */
