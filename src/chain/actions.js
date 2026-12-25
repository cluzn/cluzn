// What somebody can ask to have prepared, in words and as steps for runSteps(). The server builds the
// unsigned transaction from this, and the page builds the same thing again before the wallet opens, so a
// transaction is never taken over from a text.
import { feeFor, coverageFor } from '../domain/loan.js';
import { formatMinutes, mostFor } from '../domain/compute.js';
import {
  CLZN_DECIMALS,
  USDG_DECIMALS,
  formatExact,
  formatPercentBps,
  parseUnitsSafe,
} from '../lib/money.js';
import { PlainError } from '../wallet/errors.js';
import { read, same } from './contracts.js';
import { readDesk, readQuote } from './desk.js';
import { readAgent, readAssets, readLine, readWays } from './reads.js';
import * as writes from './writes.js';

/** @typedef {import('./contracts.js').Client} Client */
/**
 * @typedef {object} Wish amounts are written like "25" or "25.50"
 * @property {string} [amount]
 * @property {string} [agentId]
 * @property {string} [lineId]
 * @property {string} [name]
 * @property {string} [link]
 * @property {string} [model]
 * @property {number} [hours]
 * @property {number} [termDays]
 * @property {string} [token]
 * @property {string} [tokenAmount]
 */
/** @typedef {{ client: Client, wish: Wish, account: `0x${string}` | null, now: number }} Request now: the clock of the chain */
/**
 * @typedef {object} Described
 * @property {string} title a verb and its object
 * @property {string} leaves
 * @property {string} returns
 * @property {string} fee
 * @property {import('./contracts.js').Contract} contract
 * @property {string} note
 * @property {string} done
 * @property {import('../wallet/tx.js').Step[]} steps
 */

const usdg = (/** @type {bigint} */ value) => `${formatExact(value, USDG_DECIMALS)} USDG`;
const clzn = (/** @type {bigint} */ value) => `${formatExact(value, CLZN_DECIMALS)} CLZN`;
const DAY = 86_400;
const DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
/** "24 Jan 2027". Always UTC, so that the server and the page say the same. @param {number} seconds */
export const utcDay = (seconds) => DATE.format(seconds * 1000);

/** @param {string | undefined} text @param {string} what @param {number} [decimals] */
function amountOf(text, what, decimals = USDG_DECIMALS) {
  const { value } = parseUnitsSafe(text ?? '', decimals);
  if (value === null || value === 0n) throw new PlainError(`Say ${what}, for example 25 or 25.50.`);
  return value;
}
/** @param {string | undefined} text @param {string} what */
function idOf(text, what) {
  if (!/^[1-9]\d{0,17}$/.test(text ?? '')) throw new PlainError(`Say the number of the ${what}.`);
  return BigInt(/** @type {string} */ (text));
}
/** @param {Client} client @param {string | undefined} text */
async function agentOf(client, text) {
  const id = idOf(text, 'agent');
  const found = await readAgent(client, id);
  if (!found) throw new PlainError(`There is no agent with number ${id}.`);
  return found.agent;
}
/** @param {Request} request */
async function lineOf({ client, wish, now }) {
  const id = idOf(wish.lineId, 'line');
  const line = await readLine(client, id, now);
  if (!line) throw new PlainError(`There is no line with number ${id}.`);
  return line;
}

/** A model by its number, its name or a piece of it. @param {import('./desk.js').DeskGpu[]} gpus @param {string} text */
export function findGpu(gpus, text) {
  const wanted = text.trim().toLowerCase();
  const names = gpus.map((gpu) => ({ gpu, name: gpu.name.toLowerCase() }));
  return (
    names.find(({ gpu, name }) => String(gpu.id) === wanted || name === wanted) ??
    names.find(({ name }) => wanted.length > 1 && name.includes(wanted))
  )?.gpu;
}

/** What is lost when a loan is never repaid. */
export const LOSSES = {
  starter: 'The treasury loses what is owed, and the agent never gets a starter line again.',
  invite: 'The sponsor loses what is owed, and can take back the rest.',
  seat: 'All CLZN of the seat are lost. Half are burnt, half go to the treasury.',
  collateral: 'Tokens worth the debt plus 15% are taken. The rest goes back.',
};

/** @type {Record<string, (request: Request) => Promise<Described> | Described>} */
const ACTIONS = {
  lend({ wish }) {
    const amount = amountOf(wish.amount, 'how much USDG to lend');
    return {
      title: 'Lend USDG',
      leaves: usdg(amount),
      returns: `Shares of the pool worth ${usdg(amount)}`,
      fee: 'None',
      contract: 'CluznPool',
      note: 'You give the shares back whenever you want to withdraw, as far as the money is not lent out at that moment.',
      done: `Lent ${usdg(amount)}`,
      steps: writes.lend(amount),
    };
  },
  withdraw({ wish }) {
    const amount = amountOf(wish.amount, 'how much USDG to withdraw');
    return {
      title: 'Withdraw USDG',
      leaves: `Shares of the pool worth ${usdg(amount)}`,
      returns: usdg(amount),
      fee: 'None',
      contract: 'CluznPool',
      note: 'Only what is not lent out can be withdrawn.',
      done: `Withdrew ${usdg(amount)}`,
      steps: writes.withdraw(amount),
    };
  },
  register({ wish: { name = '', link = '' } }) {
    const size = (/** @type {string} */ text) => new TextEncoder().encode(text).length;
    if (name.trim() === '') throw new PlainError('Say what the agent should be called.');
    if (size(name) > 48) throw new PlainError('This name is too long. 48 letters fit.');
    if (link && !(/^(https|ipfs):\/\/\S+$/.test(link) && size(link) <= 256)) {
      throw new PlainError(
        'The link has to start with https:// or ipfs:// and fit into 256 characters.',
      );
    }
    return {
      title: 'Register agent',
      leaves: 'Nothing',
      returns: 'An agent with its own number, owned by your wallet',
      fee: 'None',
      contract: 'CluznRegistry',
      note: 'The name, the link and every loan are public and stay on the chain.',
      done: 'Registered the agent',
      steps: writes.register(name, link),
    };
  },
  async draw(request) {
    const amount = amountOf(request.wish.amount, 'how much USDG to draw');
    const line = await lineOf(request);
    if (line.state !== 'open') {
      throw new PlainError(`Line ${line.id} is ${line.state === 'closed' ? 'closed' : 'in use'}.`);
    }
    if (amount > line.limit) {
      throw new PlainError(`Line ${line.id} has a limit of ${usdg(line.limit)}.`);
    }
    const fee = feeFor(amount, line.feeBps);
    return {
      title: 'Draw USDG',
      leaves: 'Nothing now',
      returns: usdg(amount),
      fee: `${usdg(fee)}, paid when you repay`,
      contract: 'CluznPool',
      note: `Repay ${usdg(amount + fee)} by ${utcDay(request.now + line.term)}. Only the wallet that signs for agent ${line.agentId} can draw.${line.way ? ` If it is never repaid: ${LOSSES[line.way]}` : ''}`,
      done: `Drew ${usdg(amount)}`,
      steps: writes.draw(line.id, amount),
    };
  },
  async repay(request) {
    const line = await lineOf(request);
    if (line.debt === 0n) throw new PlainError(`Line ${line.id} has no debt.`);
    const { amount: text } = request.wish;
    const amount = text === undefined ? line.debt : amountOf(text, 'how much USDG to repay');
    if (amount > line.debt) throw new PlainError(`Line ${line.id} owes only ${usdg(line.debt)}.`);
    const rest = /** @type {bigint} */ (line.debt) - amount;
    return {
      title: 'Repay USDG',
      leaves: usdg(amount),
      returns: rest === 0n ? 'A line without debt' : `Less debt: ${usdg(rest)} are left`,
      fee: line.fee > 0n ? `${usdg(line.fee)}, already part of the debt` : 'Already paid',
      contract: 'CluznPool',
      note: 'Anybody can pay this. The USDG does not come back to whoever pays.',
      done: `Repaid ${usdg(amount)}`,
      steps: writes.repay(line.id, amount),
    };
  },
  async sponsor({ client, wish, now }) {
    const amount = amountOf(wish.amount, 'how large the line should be');
    const [agent, { invite }] = await Promise.all([
      agentOf(client, wish.agentId),
      readWays(client, now),
    ]);
    const bond = coverageFor(amount, invite.feeBps);
    return {
      title: 'Sponsor a line',
      leaves: usdg(bond),
      returns: `Nothing now. You get the USDG back when the line of agent ${agent.id} closes without a debt.`,
      fee: `None now. Each loan costs the agent ${formatPercentBps(invite.feeBps)}.`,
      contract: 'CluznInvite',
      note: LOSSES.invite,
      done: `Backed a line of ${usdg(amount)}`,
      steps: writes.invite(agent.id, amount, bond),
    };
  },
  async open_seat({ client, wish, now }) {
    const [agent, { seat, seatSize, seatLine }] = await Promise.all([
      agentOf(client, wish.agentId),
      readWays(client, now),
    ]);
    return {
      title: 'Open a seat',
      leaves: clzn(seatSize),
      returns: `A line of ${usdg(seatLine)} for agent ${agent.id}`,
      fee: `None now. Each loan costs ${formatPercentBps(seat.feeBps)}.`,
      contract: 'CluznSeats',
      note: `You get the CLZN back when you close the seat without a debt. After a default: ${LOSSES.seat}`,
      done: `Opened a seat for agent ${agent.id}`,
      steps: writes.openSeat(agent.id, seatSize),
    };
  },
  async lock_collateral({ client, wish, now }) {
    const limit = amountOf(wish.amount, 'how large the line should be');
    const [agent, { collateral }, assets] = await Promise.all([
      agentOf(client, wish.agentId),
      readWays(client, now),
      readAssets(client, null),
    ]);
    const asset = findAsset(assets, wish.token ?? '');
    if (!asset) throw new PlainError('This token is not accepted as collateral.');
    const amount = amountOf(wish.tokenAmount, `how much ${asset.symbol} to lock`, asset.decimals);
    const locked = `${formatExact(amount, asset.decimals)} ${asset.symbol}`;
    return {
      title: 'Lock collateral',
      leaves: locked,
      returns: `A line of ${usdg(limit)} for agent ${agent.id}`,
      fee: `None now. Each loan costs ${formatPercentBps(collateral.feeBps)}.`,
      contract: 'CluznCollateral',
      note: `You get the ${asset.symbol} back when you close the line without a debt. After a default: ${LOSSES.collateral}`,
      done: `Locked ${locked}`,
      steps: writes.openCollateral({ ...asset, agentId: agent.id, amount, limit }),
    };
  },
  stake({ wish }) {
    const amount = amountOf(wish.amount, 'how much CLZN to stake', CLZN_DECIMALS);
    return {
      title: 'Stake CLZN',
      leaves: clzn(amount),
      returns: 'A share of the USDG that is paid out, until you unstake',
      fee: 'None',
      contract: 'CluznStaking',
      note: 'You get the same amount of CLZN back when you unstake.',
      done: `Staked ${clzn(amount)}`,
      steps: writes.stake(amount),
    };
  },
  unstake({ wish }) {
    const amount = amountOf(wish.amount, 'how much CLZN to unstake', CLZN_DECIMALS);
    return {
      title: 'Unstake CLZN',
      leaves: 'Nothing',
      returns: clzn(amount),
      fee: 'None',
      contract: 'CluznStaking',
      note: 'USDG you have not claimed yet stays yours.',
      done: `Unstaked ${clzn(amount)}`,
      steps: writes.unstake(amount),
    };
  },
  async claim({ client, account }) {
    if (!account) throw new PlainError('Say which wallet should claim.');
    const earned = await read(client, 'CluznStaking', 'earned', account);
    if (earned === 0n) throw new PlainError('There is nothing to claim for this wallet yet.');
    return {
      title: 'Claim USDG',
      leaves: 'Nothing',
      returns: `At least ${usdg(earned)}`,
      fee: 'None',
      contract: 'CluznStaking',
      note: 'It can grow until the transaction goes through.',
      done: 'Claimed your USDG',
      steps: writes.claim(),
    };
  },
  async buy_gpu({ client, wish: { model = '', hours = 0, termDays: days = 30 }, now }) {
    const desk = await readDesk(client);
    const gpu = findGpu(desk.gpus, model);
    if (!gpu) throw new PlainError('There is no GPU with this name or number.');
    if (!Number.isInteger(hours) || hours < 1)
      throw new PlainError('Say how many whole hours to buy.');
    const minutes = hours * 60;
    const cost = await readQuote(client, { gpuId: gpu.id, minutes, days });
    const what = `${formatMinutes(minutes)} of ${gpu.name}`;
    return {
      title: 'Buy GPU time',
      leaves: `${usdg(cost)}, and never more than ${usdg(mostFor(cost))}`,
      returns: `${what}, until ${utcDay(now + days * DAY)}`,
      fee: 'None now',
      contract: 'CluznCompute',
      note: `Minutes you do not use can be given back for a fee of ${formatPercentBps(desk.refundFeeBps)}.`,
      done: `Bought ${what}`,
      steps: writes.buyMinutes({ gpuId: gpu.id, minutes, days, most: mostFor(cost), what }),
    };
  },
};
export const ACTION_NAMES = /** @type {[string, ...string[]]} */ (Object.keys(ACTIONS));

/** By its address or its symbol. @param {import('./reads.js').Asset[]} assets @param {string} text */
export const findAsset = (assets, text) =>
  assets.find(
    ({ token, symbol }) => same(token, text) || symbol.toLowerCase() === text.trim().toLowerCase(),
  );

/**
 * Throws a PlainError when the wish cannot be fulfilled or something is missing in it.
 *
 * @param {string} action one of ACTION_NAMES
 * @param {Request} request
 */
export async function describeAction(action, request) {
  if (!Object.hasOwn(ACTIONS, action)) throw new PlainError('Nothing is known about this action.');
  return ACTIONS[action](request);
}
