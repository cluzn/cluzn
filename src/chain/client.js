// Reads the chain without a wallet, so every page has its numbers before anybody connects.
import { createPublicClient } from 'viem';
import { chain } from '../config/chain.js';
import { transportFor } from './transports.js';

/** Everything asked for in the same moment travels as one call, and so comes from the same block. */
export const BATCH = { multicall: { batchSize: 32_768, wait: 8 } };

export const client = /** @type {import('viem').PublicClient} */ (
  createPublicClient({ chain, transport: transportFor(chain), batch: BATCH })
);
