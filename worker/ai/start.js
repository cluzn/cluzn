import { FUNCTIONS, SYSTEM } from '../../server/ai/prompt.js';
import { HOST, PORT } from './config.js';
import { createOllama } from './ollama.js';
import { createAiGateway } from './server.js';

const NEEDED = /** @type {const} */ (['AI_GATEWAY_SECRET', 'OLLAMA_URL', 'OLLAMA_MODEL']);
const TRY_AGAIN = 15_000;
/** Looks again now and then, because Ollama may be started again and has forgotten everything then. */
const LOOK = 60_000;

/**
 * Null when something is missing. It has said by itself what that is.
 *
 * @param {Partial<import('zod').infer<import('zod').ZodObject<typeof import('../../server/env.js').workerShape>>>} values
 * @param {{ port?: number, print?: Pick<Console, 'log' | 'warn' | 'error'> }} [options]
 * @returns {(() => void)[] | null} what stops it
 */
export function startAssistant(values, { port = PORT, print = console } = {}) {
  const missing = NEEDED.filter((name) => values[name] === undefined);
  if (missing.length > 0) {
    print.error(`The assistant needs ${missing.join(', ')}. It was not started.`);
    return null;
  }
  const ollama = createOllama({
    url: /** @type {string} */ (values.OLLAMA_URL),
    model: /** @type {string} */ (values.OLLAMA_MODEL),
  });
  const gateway = createAiGateway({
    secret: /** @type {string} */ (values.AI_GATEWAY_SECRET),
    ollama,
    log: (line) => print.warn(line),
  });
  const stopped = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let wasReady = false;
  let said = '';
  /** @param {string} line */
  const say = (line) => {
    if (line !== said) print.log(line);
    said = line;
  };

  const keepWarm = async () => {
    const state = await ollama.look();
    if (state !== 'ready') {
      wasReady = false;
      gateway.forget();
      say(
        state === 'offline'
          ? 'Assistant: waiting for Ollama. Is it running?'
          : `Assistant: Ollama does not have the model yet. Run "ollama pull ${ollama.model}".`,
      );
    } else if (wasReady) {
      await gateway.stay().catch((error) => print.warn(`Assistant: ${error.message}`));
    } else {
      say(`Assistant: ${ollama.model} is reading its instructions. This can take two minutes.`);
      try {
        await gateway.warmUp(
          {
            messages: [
              { role: 'system', content: SYSTEM },
              { role: 'user', content: 'Hello' },
            ],
            tools: FUNCTIONS,
          },
          stopped.signal,
        );
        wasReady = true;
        say(`Assistant: ready with ${ollama.model} on ${HOST}:${port}.`);
      } catch (error) {
        if (stopped.signal.aborted) return;
        say(`Assistant: the model could not start. ${/** @type {Error} */ (error).message}`);
      }
    }
    if (!stopped.signal.aborted) timer = setTimeout(keepWarm, wasReady ? LOOK : TRY_AGAIN);
  };

  gateway.server.on('error', (error) => {
    print.error(
      `Assistant: port ${port} cannot be used (${/** @type {any} */ (error).code}). Is another worker running?`,
    );
    stopped.abort();
    clearTimeout(timer);
  });
  gateway.server.listen(port, HOST, () => void keepWarm());
  return [
    () => {
      stopped.abort();
      clearTimeout(timer);
      gateway.server.close();
      gateway.server.closeAllConnections();
      // The model needs several GB, and nobody asks it any more.
      ollama.unload().catch(() => print.warn('Assistant: Ollama still holds the model.'));
    },
  ];
}
