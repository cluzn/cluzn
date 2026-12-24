import { robinhood, robinhoodTestnet } from 'viem/chains';

const CHAINS = { mainnet: robinhood, testnet: robinhoodTestnet };

/**
 * Testnet when nothing is set, so that a forgotten setting can never lead to real money.
 *
 * @param {string | undefined} name mainnet or testnet
 */
export function selectChain(name) {
  if (!name) return CHAINS.testnet;
  if (name === 'mainnet' || name === 'testnet') return CHAINS[name];
  throw new Error(`VITE_CHAIN must be "mainnet" or "testnet", not "${name}"`);
}

// Node has no import.meta.env. The server calls selectChain with its own checked environment.
export const chain = selectChain(import.meta.env?.VITE_CHAIN);

/** @param {string} kind @param {string} value @param {RegExp} shape */
function explorerLink(kind, value, shape) {
  if (!shape.test(value)) throw new TypeError(`Not a valid ${kind}: ${value}`);
  return `${chain.blockExplorers.default.url.replace(/\/$/, '')}/${kind}/${value}`;
}

/** @param {string} hash */
export const transactionLink = (hash) => explorerLink('tx', hash, /^0x[0-9a-f]{64}$/i);

/** @param {string} address */
export const addressLink = (address) => explorerLink('address', address, /^0x[0-9a-f]{40}$/i);
