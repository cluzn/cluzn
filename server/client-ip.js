// Turns the address of a visitor into something that can be counted but not read.
import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';

/**
 * One home connection owns a whole /64 of IPv6 addresses, so these count as one visitor.
 *
 * @param {string} ip
 * @returns {string} the IPv4 address, the first half of the IPv6 address, or "unknown"
 */
export function networkOf(ip) {
  const address = ip.trim().split('%')[0].toLowerCase();
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped) return mapped[1];
  const [head, tail] = address.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail ? tail.split(':') : [];
  // "::" stands for as many zeros as are missing. An IPv4 tail takes the room of two groups.
  const used = left.length + right.length + (address.includes('.') ? 1 : 0);
  const groups =
    tail === undefined ? left : [...left, ...Array(Math.max(8 - used, 0)).fill('0'), ...right];
  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':');
}

/** @param {string} secret @param {string} ip */
export const hashIp = (secret, ip) =>
  createHmac('sha256', secret)
    .update(`ip:${networkOf(ip)}`)
    .digest('hex')
    .slice(0, 32);
