// What was agreed when the contracts were deployed. The deployment check compares the chain with this,
// and the indexer starts at the first block. The addresses of the contracts are in addresses.js.
import { robinhood } from 'viem/chains';

/**
 * @typedef {object} Deployment
 * @property {bigint} firstBlock
 * @property {`0x${string}`} admin holds DEFAULT_ADMIN_ROLE on every contract except CluznScore
 * @property {`0x${string}`} scoreAdmin holds DEFAULT_ADMIN_ROLE on CluznScore
 * @property {`0x${string}`} guardian may press the pause button of CluznGuard
 * @property {`0x${string}`} treasury
 * @property {{ depositCap: bigint, maxLine: bigint, weekly: { CluznStarter: bigint, CluznInvite: bigint, CluznSeats: bigint, CluznCollateral: bigint } }} limits in base units of USDG
 */

/** @type {Record<number, Deployment>} */
const DEPLOYMENTS = {
  [robinhood.id]: {
    firstBlock: 145_824_550n,
    admin: '0x5552c41fCeBf8fb3385751166f33542EF6FCFaF7',
    scoreAdmin: '0xC5a08ac89304193e79D16a2876eD70b33CF27A26',
    guardian: '0xC5a08ac89304193e79D16a2876eD70b33CF27A26',
    treasury: '0x840c6A2b657dB7452b7A77A1dB8c405B70822a54',
    limits: {
      depositCap: 1_000_000_000n,
      maxLine: 25_000_000n,
      weekly: {
        CluznStarter: 50_000_000n,
        CluznInvite: 100_000_000n,
        CluznSeats: 100_000_000n,
        CluznCollateral: 100_000_000n,
      },
    },
  },
};

/** Null on a chain without a deployment. @param {number} chainId */
export const findDeployment = (chainId) => DEPLOYMENTS[chainId] ?? null;
