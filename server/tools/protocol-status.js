import { z } from 'zod';
import { contract, read } from '../../src/chain/contracts.js';
import { readPool, readStaking } from '../../src/chain/reads.js';
import { drawable } from '../../src/domain/loan.js';
import { formatPercentBps } from '../../src/lib/money.js';
import { clzn, count, fromContract, source, usdg } from './shared.js';

/** Everything a visitor can use, and what it is for. */
const PARTS = /** @type {const} */ ({
  CluznPool: 'Lending and drawing',
  CluznRegistry: 'New agents',
  CluznStarter: 'Starter lines',
  CluznInvite: 'Invite lines',
  CluznSeats: 'Seat lines',
  CluznCollateral: 'Collateral lines',
  CluznCompute: 'GPU sales',
  CluznStaking: 'Staking',
});

/** @type {import('./shared.js').Tool} */
export const protocolStatus = {
  name: 'cluzn_protocol_status',
  title: 'Status of the protocol',
  description:
    'Totals of the lending pool now: USDG lent by lenders, USDG borrowed, USDG free to borrow or withdraw, utilisation, number of lines and agents, staked CLZN, and what is paused.',
  inputSchema: z.strictObject({}),
  outputSchema: z.object({
    ok: z.literal(true),
    pool: z.object({
      deposited: z.string(),
      lentOut: z.string(),
      freeToBorrow: z.string(),
      freeToWithdraw: z.string(),
      utilisation: z.string(),
      highestUtilisation: z.string(),
      depositLimit: z.string(),
      roomForDeposits: z.string(),
      largestLine: z.string(),
    }),
    lines: z.number(),
    agents: z.number(),
    staking: z.object({ staked: z.string(), paidPerDay: z.string() }),
    paused: z.array(z.string()),
    audited: z.literal(false),
    source,
  }),

  async run(_input, { at }) {
    const { client, block } = await at();
    const names = /** @type {(keyof typeof PARTS)[]} */ (Object.keys(PARTS));
    const [pool, staking, view, stopped] = await Promise.all([
      readPool(client),
      readStaking(client),
      client.readContract({ ...contract('CluznLens'), functionName: 'poolView' }),
      Promise.all(names.map((name) => read(client, name, 'paused'))),
    ]);
    const { lineCount, agentCount, utilizationBps } = /** @type {any} */ (view);
    return {
      pool: {
        deposited: usdg(pool.totalAssets),
        lentOut: usdg(pool.principal),
        freeToBorrow: usdg(drawable({ ...pool, limit: pool.idle })),
        freeToWithdraw: usdg(pool.idle),
        utilisation: formatPercentBps(utilizationBps),
        highestUtilisation: formatPercentBps(pool.maxUtilizationBps),
        depositLimit: usdg(pool.depositCap),
        roomForDeposits: usdg(pool.room),
        largestLine: usdg(pool.maxLine),
      },
      lines: Number(lineCount),
      agents: Number(agentCount),
      staking: { staked: clzn(staking.total), paidPerDay: usdg(staking.perDay) },
      paused: names.filter((_, i) => stopped[i]).map((name) => PARTS[name]),
      audited: false,
      source: [fromContract('CluznLens', block), fromContract('CluznPool', block)],
    };
  },

  brief: ({ pool, lines, agents, staking, paused }) =>
    [
      `USDG in the pool from lenders: ${pool.deposited}. The limit is ${pool.depositLimit}.`,
      `Lent out to agents: ${pool.lentOut}. Utilisation: ${pool.utilisation}.`,
      `Free to borrow now: ${pool.freeToBorrow}. Free to withdraw now: ${pool.freeToWithdraw}.`,
      `Lines opened so far: ${lines}. Agents registered: ${agents}. Largest line the pool opens: ${pool.largestLine}.`,
      `Staked: ${staking.staked}. Paid to stakers per day: ${staking.paidPerDay}.`,
      paused.length === 0
        ? 'Nothing is paused.'
        : `Paused: ${paused.join(', ')}. Repaying and withdrawing stay open.`,
      'The contracts have not been audited.',
    ].join('\n'),
  did: ({ source: [{ block }] }) => `Read the pool at block ${count(block)}`,
};
