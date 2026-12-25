// The contracts as the app sees them. What can be read is in reads.js, what can be sent in writes.js.
import { erc20Abi } from 'viem';
import collateral from '../../abi/CluznCollateral.json' with { type: 'json' };
import compute from '../../abi/CluznCompute.json' with { type: 'json' };
import guard from '../../abi/CluznGuard.json' with { type: 'json' };
import invite from '../../abi/CluznInvite.json' with { type: 'json' };
import lens from '../../abi/CluznLens.json' with { type: 'json' };
import pool from '../../abi/CluznPool.json' with { type: 'json' };
import priceBook from '../../abi/CluznPriceBook.json' with { type: 'json' };
import registry from '../../abi/CluznRegistry.json' with { type: 'json' };
import router from '../../abi/CluznRouter.json' with { type: 'json' };
import seats from '../../abi/CluznSeats.json' with { type: 'json' };
import staking from '../../abi/CluznStaking.json' with { type: 'json' };
import starter from '../../abi/CluznStarter.json' with { type: 'json' };
import { getAddress } from '../config/addresses.js';

const ABIS = {
  CluznCollateral: collateral,
  CluznCompute: compute,
  CluznGuard: guard,
  CluznInvite: invite,
  CluznLens: lens,
  CluznPool: pool,
  CluznPriceBook: priceBook,
  CluznRegistry: registry,
  CluznRouter: router,
  CluznSeats: seats,
  CluznStaking: staking,
  CluznStarter: starter,
  CluznToken: erc20Abi,
  usdg: erc20Abi,
};

/** @typedef {keyof typeof ABIS} Contract */
/** @typedef {import('viem').PublicClient} Client */
/** @typedef {`0x${string}`} Hex */

/** The four contracts that back lines, and what the app calls them. */
export const BACKERS = /** @type {const} */ ({
  starter: 'CluznStarter',
  invite: 'CluznInvite',
  seat: 'CluznSeats',
  collateral: 'CluznCollateral',
});
/** @typedef {keyof typeof BACKERS} Way */

/** @param {Contract} name */
export const contract = (name) => ({
  address: getAddress(name),
  abi: /** @type {import('viem').Abi} */ (ABIS[name]),
});

/**
 * @param {Client} client
 * @param {Contract} name
 * @param {string} functionName
 * @param {...unknown} args
 * @returns {Promise<any>}
 */
export const read = (client, name, functionName, ...args) =>
  client.readContract({ ...contract(name), functionName, args });

/** @param {string} a @param {string | null | undefined} b */
export const same = (a, b) => a.toLowerCase() === b?.toLowerCase();
