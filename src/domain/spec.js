// What a buyer wants on a machine: an image and a public SSH key. The browser and the server use this
// same file, so both check the same rules and get the same hash. Only the hash goes on the chain.
import { keccak256, stringToBytes } from 'viem';

/** The images that can be chosen by name. */
export const IMAGES = Object.freeze({
  pytorch: Object.freeze({
    label: 'PyTorch',
    image: 'pytorch/pytorch:2.14.1-cuda12.6-cudnn9-runtime',
  }),
  cuda: Object.freeze({ label: 'CUDA base', image: 'nvidia/cuda:12.8.1-base-ubuntu24.04' }),
  ollama: Object.freeze({ label: 'Ollama', image: 'ollama/ollama:0.40.26' }),
});

/** Longer than every real key. */
export const MOST_KEY = 4_096;
const MOST_IMAGE = 255;
const FEWEST_RSA_BITS = 2_048;

/** @typedef {{ version: 1, image: string, sshKey: string, salt: string }} Spec */
/** @typedef {{ ok: true, value: string } | { ok: false, reason: 'empty' | 'private' | 'wrong', message: string }} Checked */

/** @param {string} message @param {'empty' | 'private' | 'wrong'} [reason] @returns {Checked} */
const refuse = (message, reason = 'wrong') => ({ ok: false, reason, message });

// ------------------------------------------------------------------------------------- images

const PART = '[a-z0-9]+(?:(?:\\.|_{1,2}|-+)[a-z0-9]+)*';
const REGISTRY = '(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+[a-z]{2,}';
/** A public name as docker writes it: registry, path, and a tag or a digest. */
const IMAGE = new RegExp(
  `^(?:${REGISTRY}/)?${PART}(?:/${PART})*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?(?:@sha256:[0-9a-f]{64})?$`,
);

/** Names that only mean something inside of a network. */
const INSIDE =
  /(?:^|\.)(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|test|invalid|example)$/;

/**
 * Whether an image would be fetched from a place that is not public. As in docker, the first part is the
 * name of a registry when it has a point in it or is "localhost". The provider that fetches it could reach
 * its own network that way.
 *
 * @param {string} image
 */
function isInside(image) {
  const [first, ...rest] = image.split('/');
  if (rest.length === 0) return false;
  const isRegistry = first.includes('.') || first === 'localhost';
  // A name ends in letters. Whatever does not is an address written in numbers.
  return isRegistry && (INSIDE.test(first) || !/\.[a-z]{2,}$/.test(first));
}

/** @param {string} text @returns {Checked} */
export function checkImage(text) {
  const image = text.trim();
  if (image === '') return refuse('Enter the name of a public image.', 'empty');
  if (image.length > MOST_IMAGE || !IMAGE.test(image)) {
    return refuse(
      'This is not the name of a public image. It looks like "owner/name:tag", without https://.',
    );
  }
  if (isInside(image)) return refuse('Images can only come from a public registry.');
  return { ok: true, value: image };
}

// --------------------------------------------------------------------------------------- keys

const PRIVATE = [
  /-----BEGIN/i,
  /PRIVATE[ -]*KEY/i,
  /PuTTY-User-Key-File/i,
  /Private-(Lines|MAC)/i,
  /AGE-SECRET-KEY/i,
  // "openssh-key-v1", the beginning of every private key of OpenSSH, also without its first line
  /b3BlbnNzaC1rZXkt/,
  // The key of a wallet
  /^\s*(0x)?[0-9a-f]{64}\s*$/i,
  // The words of a wallet
  /^\s*([a-z]{3,8}\s+){11,23}[a-z]{3,8}\s*$/,
];

/** Whether a text could be something that nobody may ever see. Better once too often. @param {string} text */
export const looksPrivate = (text) => PRIVATE.some((pattern) => pattern.test(text));

export const PRIVATE_WARNING =
  'This looks like a private key. It was not sent and not saved. Never paste it anywhere. Enter the public key, from the file that ends in .pub.';

/** Types that OpenSSH still trusts, and how many bytes the parts after the name have. */
const CURVES = Object.freeze({
  'ssh-ed25519': 32,
  'ecdsa-sha2-nistp256': 65,
  'ecdsa-sha2-nistp384': 97,
  'ecdsa-sha2-nistp521': 133,
});

/** The parts inside a key: each has its length in four bytes in front. Null when they do not add up. @param {Uint8Array} bytes */
function readParts(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = [];
  let at = 0;
  while (at < bytes.length) {
    if (at + 4 > bytes.length) return null;
    const end = at + 4 + view.getUint32(at);
    if (end > bytes.length) return null;
    parts.push(bytes.subarray(at + 4, end));
    at = end;
  }
  return parts;
}

/** @param {string} text */
function decode(text) {
  try {
    return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
  } catch {
    // Not base64, so not a key.
    return null;
  }
}

/** @param {Uint8Array} number how a key stores it: a zero in front when the first bit is set */
function bitsOf(number) {
  const start = number.findIndex((byte) => byte !== 0);
  return start < 0 ? 0 : (number.length - start - 1) * 8 + (32 - Math.clz32(number[start]));
}

/**
 * One public key as in a file that ends in .pub. The comment is left out: it often holds the name of a
 * person and of their computer.
 *
 * @param {string} text
 * @returns {Checked}
 */
export function checkSshKey(text) {
  if (text.trim() === '') return refuse('Enter your public SSH key.', 'empty');
  if (looksPrivate(text)) return refuse(PRIVATE_WARNING, 'private');
  const lines = text.trim().split(/\r?\n/);
  if (lines.length > 1) return refuse('Enter one key, on one line.');
  const [type, body = ''] = lines[0].split(/\s+/);
  if (text.length > MOST_KEY) return refuse('This is too long for a public key.');
  if (type === 'ssh-dss') return refuse('DSA keys are no longer safe. Use an ed25519 key.');
  if (type !== 'ssh-rsa' && !Object.hasOwn(CURVES, type)) {
    return refuse('A public key starts with ssh-ed25519, ssh-rsa or ecdsa-sha2-nistp256.');
  }
  const parts = readParts(decode(body) ?? new Uint8Array(1));
  if (!parts || new TextDecoder().decode(parts[0]) !== type) {
    return refuse('This key is damaged. Copy the whole line from the file that ends in .pub.');
  }
  if (type === 'ssh-rsa') {
    if (parts.length !== 3) return refuse('This key is damaged. Copy the whole line again.');
    if (bitsOf(parts[2]) < FEWEST_RSA_BITS) {
      return refuse(`This RSA key is too short. It needs at least ${FEWEST_RSA_BITS} bits.`);
    }
  } else if (parts.at(-1)?.length !== CURVES[/** @type {keyof typeof CURVES} */ (type)]) {
    return refuse('This key is damaged. Copy the whole line from the file that ends in .pub.');
  }
  return { ok: true, value: `${type} ${body}` };
}

// --------------------------------------------------------------------------------------- hash

/** Random, so that nobody can guess the image and the key behind a hash that everybody can see. */
export const SALT = /^[0-9a-f]{32}$/;
export const newSalt = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** JSON with sorted names and no spaces, so that the same settings are always the same text. @param {unknown} value @returns {string} */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([name, item]) => `${JSON.stringify(name)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** @param {Omit<Spec, 'version'>} spec @returns {`0x${string}`} */
export const hashSpec = ({ image, sshKey, salt }) =>
  keccak256(stringToBytes(canonicalJson({ version: 1, image, sshKey, salt })));
