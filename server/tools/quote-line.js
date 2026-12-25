import { z } from 'zod';
import { LOSSES, findAsset, utcDay } from '../../src/chain/actions.js';
import { BACKERS } from '../../src/chain/contracts.js';
import { readActive, readAgent, readAssets, readPool, readWays } from '../../src/chain/reads.js';
import { GRACE, collateralLimit, limitFor } from '../../src/domain/loan.js';
import { PER_LATE } from '../../src/domain/score.js';
import { underwrite } from '../../src/domain/underwrite.js';
import { formatPercentBps, parseUnitsSafe, USDG_DECIMALS } from '../../src/lib/money.js';
import { ToolError, agentId, amount, clzn, fromContract, iso, source, usdg } from './shared.js';

const NAMES = { starter: 'Starter', invite: 'Invite', seat: 'Seat', collateral: 'Collateral' };
const DAY = 86_400;

/** Who locks what before the line opens. @param {import('../../src/domain/underwrite.js').Verdict} verdict @param {bigint} seatSize */
const locked = ({ way, backing }, seatSize) =>
  ({
    starter: `The treasury locks ${usdg(backing)}, after a review`,
    invite: `A sponsor locks ${usdg(backing)}`,
    seat: `You lock ${clzn(seatSize)}, and the treasury locks ${usdg(backing)}`,
    collateral: `You lock an accepted token, and the treasury locks ${usdg(backing)}`,
  })[way];

/** @param {string} text @param {number} decimals @param {string} what */
function parse(text, decimals, what) {
  const { value } = parseUnitsSafe(text, decimals);
  if (value === null || value === 0n) {
    throw new ToolError(
      'invalid_input',
      `${what} has to be more than zero, with at most ${decimals} decimals.`,
    );
  }
  return value;
}

/** @type {import('./shared.js').Tool} */
export const quoteLine = {
  name: 'cluzn_quote_line',
  title: 'Compare the four ways to a line',
  description:
    'What a loan of an amount costs now, and which of the four ways to a line (starter, invite, seat, collateral) is available, with every reason. Returns fee, total to repay, due date and what happens when it is late. Use it whenever the user names the amount of a loan.',
  inputSchema: z.strictObject({
    amount: amount('USDG to borrow, for example "25"'),
    agentId: agentId.optional(),
    collateralToken: z
      .string()
      .max(42)
      .optional()
      .describe('Symbol or address of a token to lock. Only if the user names one'),
    collateralAmount: amount('How much of that token').optional(),
  }),
  outputSchema: z.object({
    ok: z.literal(true),
    amount: z.string(),
    agentId: z.string().nullable(),
    fee: z.string(),
    feeRate: z.string(),
    repay: z.string(),
    days: z.number(),
    due: z.string(),
    late: z.object({
      from: z.string(),
      costs: z.string(),
      graceDays: z.number(),
      defaultFrom: z.string(),
      then: z.string(),
    }),
    ways: z.array(
      z.object({
        way: z.string(),
        available: z.boolean(),
        reasons: z.array(
          z.object({
            rule: z.string(),
            passed: z.boolean(),
            value: z.string(),
            needed: z.string(),
          }),
        ),
        fee: z.string(),
        repay: z.string(),
        due: z.string(),
        locked: z.string(),
        afterDefault: z.string(),
      }),
    ),
    source,
  }),

  async run(input, { at }) {
    const wanted = parse(input.amount, USDG_DECIMALS, 'The amount');
    const { client, block, now } = await at();
    const id = input.agentId === undefined ? null : BigInt(input.agentId);
    const [pool, ways, assets, found, active] = await Promise.all([
      readPool(client),
      readWays(client, now),
      readAssets(client, null),
      id === null ? null : readAgent(client, id),
      id === null ? null : readActive(client, id),
    ]);
    if (id !== null && !found) {
      throw new ToolError('not_found', `There is no agent with number ${id}.`);
    }
    /** @type {import('../../src/domain/underwrite.js').Collateral | null} */
    let collateral = null;
    if (input.collateralToken && input.collateralAmount) {
      const asset = findAsset(assets, input.collateralToken);
      const { feeBps } = ways.collateral;
      const value = asset && parse(input.collateralAmount, asset.decimals, 'The collateral');
      const backs =
        asset?.price && value
          ? collateralLimit({ ...asset, amount: value, price: asset.price, feeBps })
          : 0n;
      const room = asset ? limitFor(asset.room, feeBps) : 0n;
      collateral = {
        symbol: asset?.symbol ?? 'this token',
        usable: asset?.price?.usable ?? false,
        limit: backs < room ? backs : room,
      };
    }
    const verdicts = underwrite({
      amount: wanted,
      ways,
      pool,
      assets: assets.length,
      agent: found && active ? { ...found.agent, ...active } : null,
      collateral,
    });
    const [best] = verdicts;
    const dueAt = now + best.term;
    return {
      amount: usdg(wanted),
      agentId: id === null ? null : String(id),
      fee: usdg(best.fee),
      feeRate: formatPercentBps(best.feeBps),
      repay: usdg(best.repay),
      days: best.term / DAY,
      due: iso(dueAt),
      late: {
        from: iso(dueAt),
        costs: `${PER_LATE} points of the score, and the row of loans repaid on time starts again. No extra fee.`,
        graceDays: GRACE / DAY,
        defaultFrom: iso(dueAt + GRACE),
        then: 'Anybody can mark the loan as defaulted. What was locked pays the pool, and the score is halved.',
      },
      ways: verdicts.map((verdict) => ({
        way: NAMES[verdict.way],
        available: verdict.available,
        reasons: verdict.checks,
        fee: usdg(verdict.fee),
        repay: usdg(verdict.repay),
        due: iso(now + verdict.term),
        locked: locked(verdict, ways.seatSize),
        afterDefault: LOSSES[verdict.way],
      })),
      source: [
        fromContract('CluznPool', block),
        ...verdicts.map(({ way }) => fromContract(BACKERS[way], block)),
      ],
    };
  },

  // Short, because a model on a small computer reads a few words per second. What every way misses is
  // said once.
  brief({ amount: wanted, agentId: id, fee, feeRate, repay, days, due, late, ways }) {
    const day = (/** @type {string} */ time) => utcDay(Date.parse(time) / 1000);
    const missing = ways.map((/** @type {any} */ { reasons }) =>
      reasons
        .filter((/** @type {any} */ { passed }) => !passed)
        .map((/** @type {any} */ item) => `${item.rule}: ${item.value}, needed: ${item.needed}`),
    );
    const shared = missing[0].filter((/** @type {string} */ text) =>
      missing.every((/** @type {string[]} */ list) => list.includes(text)),
    );
    const isOpen = ways.some((/** @type {any} */ { available }) => available);
    return [
      !isOpen && 'Nobody can open this line right now, on none of the four ways.',
      ...shared.map((/** @type {string} */ text) => `The reason for all four ways: ${text}.`),
      `A loan of ${wanted}${id ? ` for agent ${id}` : ''} costs a flat fee of ${fee} (${feeRate}). To repay: ${repay} within ${days} days. Drawn today it is due on ${day(due)}.`,
      `Repaid late, it loses ${late.costs} Not repaid by ${day(late.defaultFrom)}, anybody can mark it as defaulted, and only that halves the score.`,
      ...ways.map((/** @type {any} */ way, /** @type {number} */ i) => {
        const own = missing[i].filter((/** @type {string} */ text) => !shared.includes(text));
        const state = way.available ? 'available' : 'not available';
        return `${way.way}: ${state}${own.length > 0 ? ` (${own.join('; ')})` : ''}. ${way.locked}. ${way.afterDefault}`;
      }),
    ]
      .filter(Boolean)
      .join('\n');
  },
  did: ({ ways }) => {
    const open = ways.filter((/** @type {any} */ { available }) => available).length;
    return `Compared four ways, ${open === 0 ? 'none' : open} available now`;
  },
};
