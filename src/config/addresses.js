// The one place contract addresses come from. A value stays null until that contract is deployed.
// Never put an example address here, or one from another project: people send money to these.
import { robinhood, robinhoodTestnet } from 'viem/chains';
import { chain } from './chain.js';

/**
 * @typedef {'CluznToken' | 'CluznRegistry' | 'CluznScore' | 'CluznPool' | 'CluznStarter' | 'CluznInvite' | 'CluznSeats' | 'CluznPriceBook' | 'CluznCollateral' | 'CluznCompute' | 'CluznStaking' | 'CluznRouter' | 'CluznBurner' | 'CluznGuard' | 'CluznTimelock' | 'CluznLens' | 'usdg'} ContractName
 */

/** @type {Record<number, Record<ContractName, `0x${string}` | null>>} */
const ADDRESSES = {
  [robinhood.id]: {
    CluznToken: null,
    CluznRegistry: null,
    CluznScore: null,
    CluznPool: null,
    CluznStarter: null,
    CluznInvite: null,
    CluznSeats: null,
    CluznPriceBook: null,
    CluznCollateral: null,
    CluznCompute: null,
    CluznStaking: null,
    CluznRouter: null,
    CluznBurner: null,
    CluznGuard: null,
    CluznTimelock: null,
    CluznLens: null,
    usdg: null,
  },
  [robinhoodTestnet.id]: {
    CluznToken: null,
    CluznRegistry: null,
    CluznScore: null,
    CluznPool: null,
    CluznStarter: null,
    CluznInvite: null,
    CluznSeats: null,
    CluznPriceBook: null,
    CluznCollateral: null,
    CluznCompute: null,
    CluznStaking: null,
    CluznRouter: null,
    CluznBurner: null,
    CluznGuard: null,
    CluznTimelock: null,
    CluznLens: null,
    usdg: null,
  },
};

/** @param {number} chainId */
function addressesOn(chainId) {
  const addresses = ADDRESSES[chainId];
  if (!addresses) throw new Error(`Cluzn does not run on chain ${chainId}`);
  return addresses;
}

/**
 * For places that only show an address and can live without it.
 *
 * @param {ContractName} name
 * @param {number} [chainId]
 */
export const findAddress = (name, chainId = chain.id) => addressesOn(chainId)[name];

/**
 * @param {ContractName} name
 * @param {number} [chainId]
 * @returns {`0x${string}`}
 */
export function getAddress(name, chainId = chain.id) {
  const addresses = addressesOn(chainId);
  if (!Object.hasOwn(addresses, name)) throw new Error(`Unknown contract "${name}"`);
  const address = addresses[name];
  if (!address) {
    throw new Error(
      `${name} is not deployed on chain ${chainId} yet. Add it to src/config/addresses.js`,
    );
  }
  return address;
}

/** The contracts that are deployed. @param {number} chainId */
export const listAddresses = (chainId) =>
  Object.entries(addressesOn(chainId)).flatMap(([name, address]) =>
    address ? [{ name, address }] : [],
  );

/**
 * True only when every contract has an address, because the pages need them together.
 *
 * @param {number} [chainId]
 */
export const isDeployed = (chainId = chain.id) =>
  Object.values(addressesOn(chainId)).every((address) => address !== null);
