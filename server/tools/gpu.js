// The prices of GPU time, and what a number of hours costs.
import { z } from 'zod';
import { findGpu, utcDay } from '../../src/chain/actions.js';
import { readDesk } from '../../src/chain/desk.js';
import { mostFor, quoteMinutes, refundOf } from '../../src/domain/compute.js';
import { formatPercentBps } from '../../src/lib/money.js';
import { describe } from '../../src/lib/time.js';
import { ToolError, count, fromContract, iso, source, usdg } from './shared.js';

const MOST_MODELS = 20;
const NOTHING = 'No GPU is for sale yet.';

/** Why nobody can buy this model now. @param {import('../../src/chain/desk.js').Desk} desk @param {import('../../src/chain/desk.js').DeskGpu} gpu @param {number} now */
function whyNot({ paused, priceMaxAge }, gpu, now) {
  if (paused) return 'Sales are paused right now.';
  if (!gpu.enabled) return 'This model is not sold right now.';
  if (now - gpu.updatedAt > priceMaxAge) return 'The price is too old to sell at.';
  return null;
}

/** @type {import('./shared.js').Tool} */
export const gpuPrices = {
  name: 'cluzn_gpu_prices',
  title: 'GPU prices',
  description:
    'Every GPU model with its price per hour in USDG, the age of the price, whether it can be bought now, and the lengths of time that hours can be bought for.',
  inputSchema: z.strictObject({}),
  outputSchema: z.object({
    ok: z.literal(true),
    models: z
      .array(
        z.object({
          id: z.string(),
          model: z.string(),
          pricePerHour: z.string(),
          priceAge: z.string(),
          priceFrom: z.string(),
          canBuy: z.boolean(),
          reason: z.string().nullable(),
        }),
      )
      .max(MOST_MODELS),
    terms: z.array(z.object({ days: z.number(), extra: z.string() })),
    source,
  }),

  async run(_input, { at }) {
    const { client, block, now } = await at();
    const desk = await readDesk(client);
    return {
      models: desk.gpus.slice(0, MOST_MODELS).map((gpu) => {
        const reason = whyNot(desk, gpu, now);
        return {
          id: String(gpu.id),
          model: gpu.name,
          pricePerHour: usdg(gpu.price),
          priceAge: describe(Math.max(0, now - gpu.updatedAt) * 1000),
          priceFrom: iso(gpu.updatedAt),
          canBuy: reason === null,
          reason,
        };
      }),
      terms: desk.terms.map(({ days, premiumBps }) => ({
        days,
        extra: formatPercentBps(premiumBps),
      })),
      source: [fromContract('CluznCompute', block)],
    };
  },

  brief: ({ models, terms }) =>
    [
      ...(models.length === 0
        ? [NOTHING]
        : models.map(
            (/** @type {any} */ gpu) =>
              `${gpu.model} (number ${gpu.id}): ${gpu.pricePerHour} per hour, price is ${gpu.priceAge} old. ${gpu.reason ?? 'Can be bought now.'}`,
          )),
      ...terms.map(
        (/** @type {any} */ term) =>
          `Hours that stay valid for ${term.days} days cost ${term.extra} extra.`,
      ),
    ].join('\n'),
  did: ({ models, source: [{ block }] }) =>
    `Read ${models.length === 1 ? 'one GPU price' : `${models.length} GPU prices`} at block ${count(block)}`,
};

/** @type {import('./shared.js').Tool} */
export const gpuQuote = {
  name: 'cluzn_gpu_quote',
  title: 'Cost of GPU hours',
  description:
    'What a number of hours on one GPU model costs in total, until when they can be used, and how much comes back if they are not used.',
  inputSchema: z.strictObject({
    model: z.coerce.string().trim().min(1).max(60).describe('Name or number of the model'),
    hours: z.coerce.number().int().min(1).max(8_760).describe('Whole hours'),
    termDays: z.coerce
      .number()
      .int()
      .min(1)
      .max(366)
      .default(30)
      .describe('Days in which the hours can be used'),
  }),
  outputSchema: z.object({
    ok: z.literal(true),
    id: z.string(),
    model: z.string(),
    hours: z.number(),
    termDays: z.number(),
    pricePerHour: z.string(),
    extra: z.string(),
    total: z.string(),
    neverMoreThan: z.string(),
    refundIfUnused: z.string(),
    refundFee: z.string(),
    usableUntil: z.string(),
    canBuy: z.boolean(),
    reason: z.string().nullable(),
    source,
  }),

  async run({ model, hours, termDays }, { at }) {
    const { client, block, now } = await at();
    const desk = await readDesk(client);
    if (desk.gpus.length === 0) throw new ToolError('not_available', NOTHING);
    const gpu = findGpu(desk.gpus, model);
    if (!gpu) {
      const names = desk.gpus.slice(0, MOST_MODELS).map(({ name }) => name);
      throw new ToolError(
        'not_found',
        `This model is not on the list. There is: ${names.join(', ')}.`,
      );
    }
    const term = desk.terms.find(({ days }) => days === termDays);
    if (!term) {
      const days = desk.terms.map((item) => item.days).join(', ');
      throw new ToolError('invalid_input', `termDays has to be one of these: ${days}.`);
    }
    const total = quoteMinutes(gpu.price, hours * 60, term.premiumBps);
    const reason = whyNot(desk, gpu, now);
    return {
      id: String(gpu.id),
      model: gpu.name,
      hours,
      termDays,
      pricePerHour: usdg(gpu.price),
      extra: formatPercentBps(term.premiumBps),
      total: usdg(total),
      neverMoreThan: usdg(mostFor(total)),
      refundIfUnused: usdg(refundOf({ paid: total, released: 0n }, desk.refundFeeBps).back),
      refundFee: formatPercentBps(desk.refundFeeBps),
      usableUntil: iso(now + termDays * 86_400),
      canBuy: reason === null,
      reason,
      source: [fromContract('CluznCompute', block)],
    };
  },

  brief: (quote) =>
    [
      `${quote.hours} hours of ${quote.model} for ${quote.termDays} days cost ${quote.total} in total, at ${quote.pricePerHour} per hour and ${quote.extra} extra.`,
      `They can be used until ${utcDay(Date.parse(quote.usableUntil) / 1000)}. If none is used, ${quote.refundIfUnused} come back, after a fee of ${quote.refundFee}.`,
      quote.reason ?? 'They can be bought now.',
    ].join('\n'),
  did: ({ hours, model }) => `Counted what ${hours} hours of ${model} cost`,
};
