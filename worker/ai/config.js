/** Only this computer can reach the gateway. From outside it is reached through a tunnel. */
export const HOST = '127.0.0.1';
export const PORT = 8787;

/** Milliseconds between two signs of life, or the tunnel closes a stream that is silent. */
export const BEAT = 15_000;

export const LIMITS = Object.freeze({
  /** Bytes of a request. More would not fit into the memory of the model either. */
  body: 48 * 1024,
  messages: 60,
  /** Questions that may wait while one is answered. */
  queue: 10,
  /** Questions of one visitor at the same time, so that nobody can fill the queue alone. */
  each: 2,
  /** Milliseconds for one round of the model. */
  time: 90_000,
  /** Tokens of one round. */
  output: 600,
});

/** How the model runs. Little freedom, because it explains facts and does not write stories. */
export const OPTIONS = Object.freeze({
  num_ctx: 8_192,
  num_predict: LIMITS.output,
  temperature: 0.2,
  top_p: 0.9,
});
