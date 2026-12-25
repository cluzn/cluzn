// Where a machine can be reached. These three values end up in a command that a buyer copies into a
// terminal, so nothing gets through that a shell could read as more than an address.

const NAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i;
const NUMBERS = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const USER = /^[a-z0-9_][a-z0-9_.-]{0,63}$/i;

/** @typedef {{ host: string, port: number, user: string }} Connection */

/** Addresses that only exist inside a network. A buyer could never reach them. @param {number[]} parts */
const isInside = ([a, b]) =>
  a === 0 ||
  a === 10 ||
  a === 127 ||
  a >= 224 ||
  (a === 100 && b >= 64 && b < 128) ||
  (a === 169 && b === 254) ||
  (a === 172 && b >= 16 && b < 32) ||
  (a === 192 && b === 168);

/** @param {string} host */
export function isPublicHost(host) {
  const numbers = NUMBERS.exec(host)?.slice(1).map(Number);
  if (numbers) return numbers.every((part) => part < 256) && !isInside(numbers);
  // Without a letter at the end it is an odd way to write a number.
  return (
    NAME.test(host) && /[a-z][a-z0-9-]*$/i.test(host) && !/\.(local|internal|lan)$/i.test(host)
  );
}
/** @param {string} user */
export const isUser = (user) => USER.test(user);
/** @param {number} port */
export const isPort = (port) => Number.isInteger(port) && port > 0 && port < 65_536;

/** @param {unknown} value @returns {value is Connection} */
export function isConnection(value) {
  const { host, port, user } = /** @type {any} */ (value) ?? {};
  return typeof host === 'string' && isPublicHost(host) && isPort(port) && isUser(user ?? '');
}

/** @param {Connection} connection */
export const sshCommand = ({ host, port, user }) => `ssh -p ${port} ${user}@${host}`;
