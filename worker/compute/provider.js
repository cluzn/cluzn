// What every provider of machines can do. The state machine only knows this, so a new provider is one
// new file, and tests can bring one that fails wherever they like.

/** @typedef {import('../../src/domain/connection.js').Connection} Connection */
/** @typedef {{ gpuName: string, price: bigint }} Offer price: for an hour, in base units of USDG. 1 USD counts as 1 USDG. */
/** @typedef {{ jobId: bigint, gpuName: string, image: string, sshKey: string }} Order */
/**
 * starting: not there yet. running: with a connection. stopped: it costs nothing more. gone: the provider
 * does not know it any more. broken: it will never run.
 *
 * @typedef {{ state: 'starting' | 'running' | 'stopped' | 'gone' | 'broken', connection?: Connection | null }} Status
 */
/**
 * @typedef {object} Provider
 * @property {'manual' | 'runpod' | 'vast'} name
 * @property {boolean} automatic false: a person does it
 * @property {(gpuName: string) => boolean} sells
 * @property {() => Promise<Offer[]>} listOffers
 * @property {(order: Order, minutes: number) => Promise<string>} create returns the id. Asking again for
 *   the same job returns the same machine, because the answer of the first time can get lost.
 * @property {(id: string) => Promise<Status>} status
 * @property {(id: string) => Promise<void>} stop also fine when it is stopped already
 * @property {() => Promise<{ id: string, jobId: bigint, createdAt: number | null }[]>} list only machines that were made here
 */

/** A provider said no, in words that a buyer may read. Anything else is worth another try. */
export class Refusal extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'Refusal';
  }
}

const TIMEOUT = 20_000;

/** A problem of the provider that may pass. Its own text stays out, because it could hold anything. */
export class ProviderError extends Error {
  /** @param {string} provider @param {string} what @param {number} [status] */
  constructor(provider, what, status = 0) {
    super(`${provider} did not answer "${what}"${status ? ` (${status})` : ''}`);
    this.name = 'ProviderError';
    this.status = status;
  }
}

/**
 * Calls the API of a provider with our key.
 *
 * @param {{ name: string, url: string, key: string, fetcher?: typeof fetch }} options
 */
export function createCaller({ name, url, key, fetcher = fetch }) {
  /**
   * @param {'GET' | 'POST' | 'PUT' | 'DELETE'} method
   * @param {string} path
   * @param {unknown} [body]
   * @returns {Promise<any>}
   */
  return async function call(method, path, body) {
    const what = `${method} ${path.replace(/\/\d+|\?.*/g, '')}`;
    let response;
    try {
      response = await fetcher(`${url}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${key}`,
          accept: 'application/json',
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
        // Our key goes to the host above and to no other one.
        redirect: 'error',
      });
      if (response.ok) {
        const text = await response.text();
        return text === '' ? null : JSON.parse(text);
      }
    } catch (error) {
      console.warn(`${name}, ${what}: ${/** @type {Error} */ (error).name}`);
      throw new ProviderError(name, what);
    }
    console.warn(`${name}, ${what}: ${response.status}`);
    throw new ProviderError(name, what, response.status);
  };
}

/** The name of a machine says which job of which chain it belongs to. @param {number} chainId */
export function createNames(chainId) {
  const start = `cluzn-${chainId}-job-`;
  return {
    /** @param {bigint} jobId */
    of: (jobId) => `${start}${jobId}`,
    /** Null for a machine that has nothing to do with this chain. @param {unknown} name */
    read(name) {
      const number = typeof name === 'string' && name.startsWith(start) && name.slice(start.length);
      return number && /^[1-9]\d{0,17}$/.test(number) ? BigInt(number) : null;
    },
  };
}

/** 0.34 USD becomes 340000. Prices of providers are numbers, so this is where they stop being ones. @param {unknown} dollars @returns {bigint | null} */
export function toUnits(dollars) {
  if (typeof dollars !== 'number' || !(dollars > 0) || dollars > 10_000) return null;
  return BigInt(dollars.toFixed(6).replace('.', ''));
}
