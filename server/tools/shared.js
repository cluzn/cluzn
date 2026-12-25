// What the seven functions have in common: how they read the chain, and how their results look.
import { z } from 'zod';
import { getAddress } from '../../src/config/addresses.js';
import { CLZN_DECIMALS, USDG_DECIMALS, formatExact } from '../../src/lib/money.js';

/**
 * @typedef {object} Context
 * @property {import('../db.js').Db} db
 * @property {import('viem').Chain} chain
 * @property {boolean} deployed
 * @property {`0x${string}` | null} account the wallet that is signed in
 * @property {() => Promise<{ client: import('viem').PublicClient, block: bigint, now: number }>} at
 *   the chain at one block, the same for everything one question asks. now: its time in seconds
 */
/**
 * @typedef {object} Tool
 * @property {string} name
 * @property {string} title
 * @property {string} description written for a model
 * @property {z.ZodObject} inputSchema
 * @property {z.ZodType} outputSchema
 * @property {(input: any, context: Context) => Promise<any>} run
 * @property {(result: any) => string} brief the result in few words, for a model and for people
 * @property {string} [aside] what only our own assistant has to know about the result
 * @property {(result: any) => string} did what was done, for the list of steps
 */

/** A reason why there is no result. It is an answer, not a failure of the server. */
export class ToolError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

/**
 * @param {Pick<import('../create-app.js').Services, 'db' | 'chain' | 'client' | 'deployed'>} services
 * @param {`0x${string}` | null} [account]
 * @returns {Context}
 */
export function createContext({ db, chain, client, deployed }, account = null) {
  /** @type {ReturnType<Context['at']> | undefined} */
  let pinned;
  const pin = async () => {
    const { number, timestamp } = await client.getBlock();
    return {
      block: number,
      now: Number(timestamp),
      client: /** @type {import('viem').PublicClient} */ ({
        ...client,
        readContract: (/** @type {any} */ call) =>
          client.readContract({ ...call, blockNumber: number }),
      }),
    };
  };
  return {
    db,
    chain,
    deployed,
    account,
    at() {
      pinned ??= pin().catch((error) => {
        pinned = undefined;
        throw error;
      });
      return pinned;
    },
  };
}

// ------------------------------------------------------------------------------------- input

export const agentId = z.coerce
  .string()
  .regex(/^[1-9]\d{0,17}$/, 'must be the number of an agent, for example 7')
  .describe('Number of an agent');
export const lineId = z.coerce
  .string()
  .regex(/^[1-9]\d{0,17}$/, 'must be the number of a line, for example 3')
  .describe('Number of a line');
/** @param {string} words */
export const amount = (words) =>
  z.coerce
    .string()
    .regex(/^\d{1,15}(\.\d{1,18})?$/, 'must be a number like 25 or 25.50, without commas')
    .describe(words);
export const wallet = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'must be an address: 0x and 40 characters')
  .describe('Address of a wallet');

// ------------------------------------------------------------------------------------ output

export const source = z.array(
  z.union([
    z.object({ contract: z.string(), address: z.string(), block: z.string() }),
    z.object({ database: z.string(), block: z.string().nullable(), time: z.string().nullable() }),
  ]),
);

/** @param {import('../../src/config/addresses.js').ContractName} name @param {bigint} block */
export const fromContract = (name, block) => ({
  contract: name,
  address: getAddress(name),
  block: String(block),
});

/** @param {{ last_block: string, updated_at: Date } | null} state */
export const fromDatabase = (state) => ({
  database: 'Copy of the chain',
  block: state ? String(state.last_block) : null,
  time: state ? state.updated_at.toISOString() : null,
});

/** Amounts leave as exact text with their unit, because models that read base units misplace the point.
 * @param {bigint} value */
export const usdg = (value) => `${formatExact(value, USDG_DECIMALS)} USDG`;
/** @param {bigint} value */
export const clzn = (value) => `${formatExact(value, CLZN_DECIMALS)} CLZN`;
/** @param {number} seconds */
export const iso = (seconds) => new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');
/** @param {number | string | bigint} value */
export const count = (value) => String(value).replace(/\B(?=(\d{3})+$)/g, ',');

/**
 * A name that a stranger chose. It can only be shown, so everything that could look like something else
 * to a model or a page is taken out.
 *
 * @param {string} text
 */
export const strangeText = (text) =>
  text
    .replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[<>{}|"“”„`]/g, '')
    .trim()
    .slice(0, 48);

/** The same, marked as a quotation. @param {string} text */
export const quoted = (text) => `"${strangeText(text)}"`;
