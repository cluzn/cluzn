import { formatClzn, formatUsdg } from '../../lib/money.js';

/**
 * One line of GET /api/public/events. Amounts are strings of base units, as everywhere in the API.
 *
 * @typedef {object} PublicEvent
 * @property {'loan_drawn' | 'loan_repaid' | 'line_opened' | 'gpu_bought' | 'clzn_burned'} kind
 * @property {string} txHash
 * @property {string} [agentId]
 * @property {string} [amount] USDG, or CLZN when it was burnt
 * @property {number} [minutes] for GPU time
 */

const DIGITS = /^\d{1,78}$/;

/** @param {number} minutes */
const hours = (minutes) => {
  const count = Number((minutes / 60).toFixed(1));
  return `${count} GPU ${count === 1 ? 'hour' : 'hours'}`;
};

/**
 * What happened, in words. Null when something is missing: a gap is better than a guess.
 *
 * @param {PublicEvent} event
 * @returns {string | null}
 */
export function describeEvent({ kind, txHash, agentId, amount, minutes }) {
  if (!/^0x[0-9a-f]{64}$/i.test(txHash ?? '')) return null;
  if (kind === 'gpu_bought') {
    return Number.isInteger(minutes) && Number(minutes) > 0
      ? `${hours(Number(minutes))} bought`
      : null;
  }
  if (!DIGITS.test(amount ?? '')) return null;
  const value = BigInt(amount ?? 0);
  if (kind === 'clzn_burned') return `${formatClzn(value)} burnt`;
  if (!DIGITS.test(agentId ?? '')) return null;
  if (kind === 'loan_drawn') return `Agent ${agentId} drew ${formatUsdg(value)}`;
  if (kind === 'loan_repaid') return `Agent ${agentId} repaid ${formatUsdg(value)}`;
  if (kind === 'line_opened') return `Agent ${agentId} got a line of ${formatUsdg(value)}`;
  return null;
}
