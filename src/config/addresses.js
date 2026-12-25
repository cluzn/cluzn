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
    CluznToken: '0xf2486f57C181d61cE1d5eD79298a5855ae6985ED',
    CluznRegistry: '0x4fd75e7F093233Ae942387302B60763F712a47Fa',
    CluznScore: '0x9BFa17eD365Cbb8F39963eDf323d39998f2083AB',
    CluznPool: '0x10b398d500d425ACC65817ed72E6bD66f77E90B0',
    CluznStarter: '0xED04566d0333Eaa6BdE5960b2f9A05E90A307e07',
    CluznInvite: '0x033448b3Ae5E30b6A0dd4b35cE874186C356F40E',
    CluznSeats: '0x0D2cFC56c334cEa39C355A7a2f615feF97F1e9Fc',
    CluznPriceBook: '0x0D0780e8a9c16B5C30B688AF02B410e780F177F9',
    CluznCollateral: '0xe86610Cd39796Eddafc74298CaB5841912CFb37e',
    CluznCompute: '0xa60266Cdc295AF456D4016Af48ff5aE161244623',
    CluznStaking: '0x546bbB36CB264eb95e1b7043227Dad776f48413d',
    CluznRouter: '0x3F61F91cBF10eFc93cE2Dd76C38D7b2f1D338EA7',
    CluznBurner: '0x05909e0b84F30F54918362DF11396e8C060F1aA4',
    CluznGuard: '0x09F9EfE8685435C24c3714A999645de710469037',
    CluznTimelock: '0xf2785e14aD5a55b74Afa982853Cf7952994a82E0',
    CluznLens: '0x49EedEb756E2aA476a7ac63A85D101322A8787A9',
    usdg: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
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

/**
 * The address behind a name that came from somewhere else, for example from an answer of the API. What such
 * an answer says about the address itself is never used.
 *
 * @param {unknown} name
 * @returns {`0x${string}` | null} null for a name that is not ours
 */
export const addressOf = (name) =>
  listAddresses(chain.id).find((item) => item.name === name)?.address ?? null;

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
