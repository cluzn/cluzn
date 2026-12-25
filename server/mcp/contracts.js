// The addresses and ABIs of the contracts, as one document for programs.
import { erc20Abi } from 'viem';
import burner from '../../abi/CluznBurner.json' with { type: 'json' };
import collateral from '../../abi/CluznCollateral.json' with { type: 'json' };
import compute from '../../abi/CluznCompute.json' with { type: 'json' };
import guard from '../../abi/CluznGuard.json' with { type: 'json' };
import invite from '../../abi/CluznInvite.json' with { type: 'json' };
import lens from '../../abi/CluznLens.json' with { type: 'json' };
import pool from '../../abi/CluznPool.json' with { type: 'json' };
import priceBook from '../../abi/CluznPriceBook.json' with { type: 'json' };
import registry from '../../abi/CluznRegistry.json' with { type: 'json' };
import router from '../../abi/CluznRouter.json' with { type: 'json' };
import score from '../../abi/CluznScore.json' with { type: 'json' };
import seats from '../../abi/CluznSeats.json' with { type: 'json' };
import staking from '../../abi/CluznStaking.json' with { type: 'json' };
import starter from '../../abi/CluznStarter.json' with { type: 'json' };
import timelock from '../../abi/CluznTimelock.json' with { type: 'json' };
import token from '../../abi/CluznToken.json' with { type: 'json' };
import { findAddress } from '../../src/config/addresses.js';
import { CONTRACT_JOBS } from '../../src/config/contract-jobs.js';
import { abiText } from './abi-text.js';

/** @type {Record<string, readonly any[]>} */
export const ABIS = {
  CluznBurner: burner,
  CluznCollateral: collateral,
  CluznCompute: compute,
  CluznGuard: guard,
  CluznInvite: invite,
  CluznLens: lens,
  CluznPool: pool,
  CluznPriceBook: priceBook,
  CluznRegistry: registry,
  CluznRouter: router,
  CluznScore: score,
  CluznSeats: seats,
  CluznStaking: staking,
  CluznStarter: starter,
  CluznTimelock: timelock,
  CluznToken: token,
  usdg: erc20Abi,
};

/** @param {number} chainId */
export const describeContracts = (chainId) => ({
  chainId,
  audited: false,
  abiFormat:
    'One line of Solidity for each entry. parseAbi() of viem and Interface of ethers read it.',
  contracts: [
    ...CONTRACT_JOBS,
    /** @type {const} */ (['usdg', 'The dollar token that is lent. Not ours']),
  ].map(([name, job]) => ({
    name,
    job,
    // Null while a contract is not deployed on this network.
    address: findAddress(name, chainId),
    abi: abiText(ABIS[name]),
  })),
});
