// Reads the metadata file of an agent. Its address and everything in it come from a stranger, who may
// want to reach our own network through this server or fill its memory. So: https only, public addresses
// only, checked for every step, little time, little data, and the result is two plain texts.
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

const TIMEOUT = 3_000;
const MOST_BYTES = 100 * 1024;
const MOST_REDIRECTS = 3;
const MOST_LETTERS = 600;
/** The only place where files of IPFS are read from. ipfs.io and dweb.link refuse servers without an
 * agreement (429, December 2026). */
const GATEWAY = 'https://ipfs.filebase.io/ipfs/';

/** @typedef {{ state: 'read', description: string | null, website: string | null } | { state: 'refused' | 'unreadable' }} Profile */
/** @typedef {(uri: string) => Promise<Profile | null>} ReadProfile null when the owner gave no address */
/** @typedef {{ status: number, headers: import('node:http').IncomingHttpHeaders, body: AsyncIterable<Uint8Array> & { destroy?: () => void } }} Answer */

const closed = new BlockList();
for (const [net, prefix] of /** @type {[string, number][]} */ ([
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.31.196.0', 24],
  ['192.52.193.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['192.175.48.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])) {
  closed.addSubnet(net, prefix, 'ipv4');
}
/** Only 2000::/3 is in public use. These parts of it are not, or carry an IPv4 address inside. */
const open6 = new BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
const closed6 = new BlockList();
for (const [net, prefix] of /** @type {[string, number][]} */ ([
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
])) {
  closed6.addSubnet(net, prefix, 'ipv6');
}

/** Whether an address belongs to a computer on the open internet. @param {string} address */
export function isPublic(address) {
  const family = isIP(address);
  if (family === 4) return !closed.check(address, 'ipv4');
  if (family === 6) return open6.check(address, 'ipv6') && !closed6.check(address, 'ipv6');
  return false;
}

/** The address to ask, or null when it is of a kind we never open. @param {string} uri */
export function toUrl(uri) {
  const ipfs = /^ipfs:\/\/(?:ipfs\/)?([a-z0-9]{40,100})((?:\/[\w.~%-]+)*)\/?$/i.exec(uri);
  const text = ipfs ? `${GATEWAY}${ipfs[1]}${ipfs[2]}` : uri;
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  // Dots in the path must not lead to another part of the gateway.
  if (ipfs && !url.href.startsWith(`${GATEWAY}${ipfs[1]}`)) return null;
  const isPlain = url.username === '' && url.password === '' && url.port === '';
  return url.protocol === 'https:' && isPlain ? url : null;
}

/** Text without line breaks, and without signs that hide or turn around what follows. @param {unknown} value */
function toText(value) {
  if (typeof value !== 'string') return null;
  const clean = value
    .replace(/\s+/g, ' ')
    .replace(/[\p{C}\u2028\u2029]/gu, '')
    .trim();
  const letters = [...clean];
  if (letters.length === 0) return null;
  return letters.length > MOST_LETTERS ? `${letters.slice(0, MOST_LETTERS).join('')}…` : clean;
}

/** Connects to the address that was checked. The name is only used for the certificate, so it cannot be
 * looked up a second time with another result.
 * @param {{ url: URL, address: string, signal: AbortSignal }} call @returns {Promise<Answer>} */
const connectTo = ({ url, address, signal }) =>
  new Promise((resolve, reject) => {
    request(
      {
        host: address,
        servername: isIP(hostOf(url)) ? '' : url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        headers: { host: url.host, accept: 'application/json', 'accept-encoding': 'identity' },
        agent: false,
        signal,
      },
      (response) =>
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body: response }),
    )
      .on('error', reject)
      .end();
  });

/** @param {URL} url */
const hostOf = (url) => url.hostname.replace(/^\[|\]$/g, '');

class Refused extends Error {}

/**
 * @param {object} [options] tests bring their own
 * @param {(host: string) => Promise<string[]>} [options.resolve]
 * @param {typeof connectTo} [options.connect]
 * @param {number} [options.timeout]
 * @returns {ReadProfile}
 */
export function createProfileReader({
  resolve = async (host) => (await lookup(host, { all: true })).map(({ address }) => address),
  connect = connectTo,
  timeout = TIMEOUT,
} = {}) {
  /** @param {URL} url @param {AbortSignal} signal */
  const open = async (url, signal) => {
    const host = hostOf(url);
    const addresses = isIP(host) ? [host] : await resolve(host);
    // One private address among them is enough. Honest names have none.
    if (addresses.length === 0 || !addresses.every(isPublic)) throw new Refused();
    return connect({ url, address: addresses[0], signal });
  };

  /** @param {Answer} answer */
  const readBody = async ({ headers, body }) => {
    const chunks = [];
    let size = Number(headers['content-length'] ?? 0);
    if (size > MOST_BYTES) {
      body.destroy?.();
      throw new Error('too large');
    }
    size = 0;
    for await (const chunk of body) {
      size += chunk.length;
      // Leaving the loop closes the connection.
      if (size > MOST_BYTES) throw new Error('too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  };

  /** @param {string} uri @param {AbortSignal} signal @returns {Promise<Profile>} */
  const read = async (uri, signal) => {
    let url = toUrl(uri);
    for (let step = 0; step <= MOST_REDIRECTS; step += 1) {
      if (!url) throw new Refused();
      const answer = await open(url, signal);
      const { location } = answer.headers;
      if (answer.status >= 300 && answer.status < 400 && location) {
        answer.body.destroy?.();
        url = URL.canParse(location, url.href) ? toUrl(new URL(location, url).href) : null;
        continue;
      }
      if (answer.status !== 200) {
        answer.body.destroy?.();
        throw new Error(`status ${answer.status}`);
      }
      const data = JSON.parse(await readBody(answer));
      if (typeof data !== 'object' || data === null) throw new Error('not an object');
      const site = data.external_url ?? data.website;
      return {
        state: 'read',
        description: toText(data.description),
        website:
          typeof site === 'string' && site.length <= 300 ? (toUrl(site)?.href ?? null) : null,
      };
    }
    throw new Refused();
  };

  return async (uri) => {
    if (uri === '') return null;
    const signal = AbortSignal.timeout(timeout);
    /** @type {Promise<never>} looking up a name cannot be stopped, but we can stop waiting for it */
    const late = new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('too slow')), { once: true });
    });
    try {
      return await Promise.race([read(uri, signal), late]);
    } catch (error) {
      if (error instanceof Refused) return { state: 'refused' };
      // Not the message: it can hold text of the stranger.
      console.warn(`A metadata file could not be read: ${/** @type {Error} */ (error).name}`);
      return { state: 'unreadable' };
    }
  };
}
