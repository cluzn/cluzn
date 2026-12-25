// Builds a transaction and tries it on the chain without sending it. There is no key in this file and
// nothing that could sign: the wallet of the visitor does that, after they read everything.
import { encodeFunctionData, erc20Abi } from 'viem';
import { z } from 'zod';
import { ACTION_NAMES, describeAction } from '../../src/chain/actions.js';
import { explain } from '../../src/wallet/errors.js';
import { SKIP } from '../../src/wallet/tx.js';
import { ToolError, agentId, amount, fromContract, lineId, source, wallet } from './shared.js';

const transaction = z.object({
  to: z.string(),
  data: z.string(),
  value: z.string(),
  chainId: z.number(),
});
const NEEDS_WALLET = new Set(['lend', 'withdraw', 'claim']);

/** @param {import('../../src/wallet/tx.js').Call} call @param {number} chainId */
const unsigned = ({ address, abi, functionName, args = [], value = 0n }, chainId) => ({
  to: address,
  data: encodeFunctionData({ abi, functionName, args: /** @type {any} */ (args) }),
  value: String(value),
  chainId,
});

/** @type {import('./shared.js').Tool} */
export const prepareTransaction = {
  name: 'cluzn_prepare_transaction',
  title: 'Prepare a transaction',
  description:
    'Builds an unsigned transaction that the user can review and sign in their own wallet. It never signs and never sends. Only when the user asks to do something and names every value. Actions: lend (amount), withdraw (amount), register (name, link), draw (lineId, amount), repay (lineId, amount), sponsor (agentId, amount), open_seat (agentId), lock_collateral (agentId, token, tokenAmount, amount), stake (amount in CLZN), unstake (amount in CLZN), claim, buy_gpu (model, hours, termDays).',
  inputSchema: z.strictObject({
    action: z.enum(ACTION_NAMES),
    amount: amount('USDG, or CLZN for stake and unstake').optional(),
    agentId: agentId.optional(),
    lineId: lineId.optional(),
    name: z.string().trim().min(1).max(48).optional().describe('Name for a new agent'),
    link: z.string().trim().max(256).optional().describe('Link for a new agent'),
    model: z.coerce.string().trim().max(60).optional().describe('GPU name or number'),
    hours: z.coerce.number().int().min(1).max(8_760).optional(),
    termDays: z.coerce.number().int().min(1).max(366).optional(),
    token: z.string().max(42).optional().describe('Symbol or address of a collateral token'),
    tokenAmount: amount('How much of that token').optional(),
    from: wallet.optional(),
  }),
  outputSchema: z.object({
    ok: z.literal(true),
    action: z.string(),
    arguments: z.record(z.string(), z.union([z.string(), z.number()])),
    title: z.string(),
    summary: z.object({
      leaves: z.string(),
      returns: z.string(),
      fee: z.string(),
      contract: z.string(),
      note: z.string(),
    }),
    transaction,
    approvals: z.array(z.object({ what: z.string(), needed: z.boolean(), transaction })),
    simulation: z.object({
      state: z.enum(['works', 'refused', 'not_run']),
      reason: z.string().nullable(),
    }),
    signed: z.literal(false),
    source,
  }),

  async run({ action, from, ...wish }, { at, chain, account: signedIn }) {
    const account = from ?? signedIn;
    if (!account && NEEDS_WALLET.has(action)) {
      throw new ToolError(
        'needs_wallet',
        'The address of the wallet is missing. Connect a wallet and sign in, or say the address.',
      );
    }
    const { client, block, now } = await at();
    const plan = await describeAction(action, { client, wish, account, now });
    const context = /** @type {any} */ ({ account, reader: client });
    const [main, ...before] = [...plan.steps].reverse();
    // Everything before the last step allows a contract to take exactly the amount of the last one.
    const approvals = await Promise.all(
      before.reverse().map(async (step) => {
        const call = step.write(null, context);
        const waiting = !account || (await step.prepare?.(context)) !== SKIP;
        return { call, what: step.label, needed: waiting };
      }),
    );
    const prepared = await main.prepare?.(context);
    const call = main.write(prepared, context);

    /** @returns {Promise<{ state: 'works' | 'refused' | 'not_run', reason: string | null }>} */
    const simulate = async () => {
      if (!account) return { state: 'not_run', reason: 'It needs the address of a wallet.' };
      const open = approvals.filter(({ needed }) => needed);
      for (const { call: allowance } of open) {
        const [, needed] = /** @type {[string, bigint]} */ (
          /** @type {unknown} */ (allowance.args)
        );
        const balance = await client.readContract({
          address: allowance.address,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [account],
        });
        if (balance < needed) {
          return { state: 'refused', reason: 'There are not enough tokens in the wallet.' };
        }
      }
      if (open.length > 0) {
        return { state: 'not_run', reason: 'It can only be tried after the permission is given.' };
      }
      try {
        await client.simulateContract(
          /** @type {any} */ ({ ...call, account, blockNumber: block }),
        );
        return { state: 'works', reason: null };
      } catch (error) {
        return { state: 'refused', reason: explain(error).text };
      }
    };
    return {
      action,
      arguments: wish,
      title: plan.title,
      summary: {
        leaves: plan.leaves,
        returns: plan.returns,
        fee: plan.fee,
        contract: plan.contract,
        note: plan.note,
      },
      transaction: unsigned(call, chain.id),
      approvals: approvals.map(({ call: allowance, what, needed }) => ({
        what,
        needed,
        transaction: unsigned(allowance, chain.id),
      })),
      simulation: await simulate(),
      signed: false,
      source: [fromContract(plan.contract, block)],
    };
  },

  brief: ({ title, summary, approvals, simulation }) =>
    [
      `Prepared, not signed and not sent: ${title}.`,
      `Leaves the wallet: ${summary.leaves}. You get: ${summary.returns}. Fee: ${summary.fee}.`,
      summary.note,
      ...approvals
        .filter((/** @type {any} */ { needed }) => needed)
        .map((/** @type {any} */ { what }) => `First the wallet asks for a permission: ${what}.`),
      {
        works: 'A trial run on the chain worked.',
        refused: `A trial run failed: ${simulation.reason}`,
        not_run: `There was no trial run. ${simulation.reason}`,
      }[/** @type {'works' | 'refused' | 'not_run'} */ (simulation.state)],
      'Nothing happens until a wallet signs and sends it.',
    ].join('\n'),
  aside: 'The user sees it as a card below the answer and signs it in their own wallet.',
  did: ({ title }) => `Prepared: ${title}`,
};
