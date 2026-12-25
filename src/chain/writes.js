// Everything the app can send, as steps for runSteps() in src/wallet/tx.js. Each function returns the
// steps in the order they have to happen. Amounts are exact, and so is every permission to take tokens.
import { formatMinutes } from '../domain/compute.js';
import { CLZN_DECIMALS, USDG_DECIMALS, formatExact, formatUsdg } from '../lib/money.js';
import { PlainError } from '../wallet/errors.js';
import { SKIP, allow } from '../wallet/tx.js';
import { BACKERS, contract, read } from './contracts.js';

/** @typedef {import('../wallet/tx.js').Step} Step */
/** @typedef {import('./contracts.js').Contract} Contract */
/** @typedef {import('./contracts.js').Hex} Hex */

/** @param {string} label @param {Contract} name @param {string} functionName @param {...unknown} args @returns {Step} */
const send = (label, name, functionName, ...args) => ({
  label,
  write: () => ({ ...contract(name), functionName, args }),
});

/** @param {bigint} amount @param {Contract} spender */
const allowUsdg = (amount, spender) =>
  allow({
    token: contract('usdg').address,
    symbol: 'USDG',
    decimals: USDG_DECIMALS,
    spender: contract(spender).address,
    amount,
  });
/** @param {bigint} amount @param {Contract} spender */
const allowClzn = (amount, spender) =>
  allow({
    token: contract('CluznToken').address,
    symbol: 'CLZN',
    decimals: CLZN_DECIMALS,
    spender: contract(spender).address,
    amount,
  });

/** @param {bigint} amount */
const usdg = (amount) => `${formatExact(amount, USDG_DECIMALS)} USDG`;
/** @param {bigint} amount */
const clzn = (amount) => `${formatExact(amount, CLZN_DECIMALS)} CLZN`;

// --------------------------------------------------------------------------------------- lend

/** @param {bigint} amount @returns {Step[]} */
export const lend = (amount) => [
  allowUsdg(amount, 'CluznPool'),
  {
    label: `Lend ${usdg(amount)}`,
    write: (_, { account }) => ({
      ...contract('CluznPool'),
      functionName: 'deposit',
      args: [amount, account],
    }),
  },
];

/**
 * @param {bigint} amount
 * @param {{ everything?: boolean }} [options] everything: gives back all shares, so that no dust stays behind
 * @returns {Step[]}
 */
export const withdraw = (amount, { everything = false } = {}) => [
  {
    label: `Withdraw ${usdg(amount)}`,
    async prepare({ account, reader }) {
      if (!everything) return null;
      const [shares, most] = await Promise.all([
        read(reader, 'CluznPool', 'balanceOf', account),
        read(reader, 'CluznPool', 'maxRedeem', account),
      ]);
      // Somebody may have borrowed in the meantime. Then the exact amount decides.
      return shares > 0n && shares === most ? shares : null;
    },
    write: (shares, { account }) => ({
      ...contract('CluznPool'),
      functionName: shares ? 'redeem' : 'withdraw',
      args: [shares ?? amount, account, account],
    }),
  },
];

// ------------------------------------------------------------------------------------- agents

/** @param {string} name @param {string} uri @returns {Step[]} */
export const register = (name, uri) => [
  send(`Register ${name}`, 'CluznRegistry', 'register', name, uri),
];

/** @param {bigint} agentId @param {Hex} account @returns {Step[]} */
export const proposeWallet = (agentId, account) => [
  send('Propose the agent wallet', 'CluznRegistry', 'proposeWallet', agentId, account),
];

/** Has to come from the new wallet. @param {bigint} agentId @returns {Step[]} */
export const acceptWallet = (agentId) => [
  send('Accept signing for this agent', 'CluznRegistry', 'acceptWallet', agentId),
];

// -------------------------------------------------------------------------------------- lines

/** @param {bigint} lineId @param {bigint} amount @returns {Step[]} */
export const draw = (lineId, amount) => [
  send(`Draw ${usdg(amount)}`, 'CluznPool', 'draw', lineId, amount),
];

/** @param {bigint} lineId @param {bigint} amount @returns {Step[]} */
export const repay = (lineId, amount) => [
  allowUsdg(amount, 'CluznPool'),
  {
    ...send(`Repay ${usdg(amount)}`, 'CluznPool', 'repay', lineId, amount),
    async prepare({ reader }) {
      const debt = await read(reader, 'CluznPool', 'debtOf', lineId);
      if (debt === 0n) throw new PlainError('This line has no debt any more. Nothing was sent.');
    },
  },
];

/** @param {bigint} lineId @returns {Step[]} */
export const markDefault = (lineId) => [
  send('Mark the loan as defaulted', 'CluznPool', 'markDefault', lineId),
];

/** Gives the backing to whoever locked it. @param {'invite' | 'seat' | 'collateral'} way @param {bigint} lineId @returns {Step[]} */
export const closeLine = (way, lineId) => [
  send(`Close line ${lineId}`, BACKERS[way], way === 'seat' ? 'closeSeat' : 'close', lineId),
];

/** Finishes a defaulted position. Anybody can do it. @param {bigint} lineId @returns {Step[]} */
export const settle = (lineId) => [
  send('Settle the collateral', 'CluznCollateral', 'settle', lineId),
];

/** @param {bigint} agentId @param {bigint} limit @param {bigint} bond what the sponsor saw @returns {Step[]} */
export const invite = (agentId, limit, bond) => [
  allowUsdg(bond, 'CluznInvite'),
  send(`Back a line of ${formatUsdg(limit)}`, 'CluznInvite', 'invite', agentId, limit, bond),
];

/** What a default left of the bonds. @returns {Step[]} */
export const claimRefund = () => [send('Take back what is left', 'CluznInvite', 'claimRefund')];

/** @param {bigint} agentId @param {bigint} size what the visitor saw @returns {Step[]} */
export const openSeat = (agentId, size) => [
  allowClzn(size, 'CluznSeats'),
  send(`Lock ${clzn(size)}`, 'CluznSeats', 'openSeat', agentId, size),
];

/**
 * @param {{ agentId: bigint, token: Hex, symbol: string, decimals: number, amount: bigint, limit: bigint }} position
 * @returns {Step[]}
 */
export const openCollateral = ({ agentId, token, symbol, decimals, amount, limit }) => [
  allow({ token, symbol, decimals, spender: contract('CluznCollateral').address, amount }),
  send(
    `Lock ${formatExact(amount, decimals)} ${symbol}`,
    'CluznCollateral',
    'open',
    agentId,
    token,
    amount,
    limit,
  ),
];

// ------------------------------------------------------------------------------------- staking

/** @param {bigint} amount @returns {Step[]} */
export const stake = (amount) => [
  allowClzn(amount, 'CluznStaking'),
  send(`Stake ${clzn(amount)}`, 'CluznStaking', 'stake', amount),
];

/** @param {bigint} amount @returns {Step[]} */
export const unstake = (amount) => [
  send(`Unstake ${clzn(amount)}`, 'CluznStaking', 'unstake', amount),
];

/** @returns {Step[]} */
export const claim = () => [
  {
    ...send('Claim USDG', 'CluznStaking', 'claim'),
    async prepare({ account, reader }) {
      // The contract would take the call and pay nothing.
      if ((await read(reader, 'CluznStaking', 'earned', account)) === 0n) return SKIP;
    },
  },
];

// ------------------------------------------------------------------------------------ compute

/**
 * @param {{ gpuId: bigint, minutes: number, days: number, most: bigint, what: string }} order most: the buyer
 *   never pays more than this, whatever happens to the price on the way
 * @returns {Step[]}
 */
export const buyMinutes = ({ gpuId, minutes, days, most, what }) => [
  allowUsdg(most, 'CluznCompute'),
  send(`Buy ${what}`, 'CluznCompute', 'buy', gpuId, minutes, BigInt(days), most),
];

/** Asks for a machine. The settings must be saved before. @param {{ orderId: bigint, minutes: number, specHash: Hex }} job @returns {Step} */
export const requestJob = ({ orderId, minutes, specHash }) =>
  send(
    `Ask for ${formatMinutes(minutes)} from order ${orderId}`,
    'CluznCompute',
    'requestJob',
    orderId,
    minutes,
    specHash,
  );

/** Before the start, or when nobody settled in time. @param {bigint} jobId @param {string} label @returns {Step[]} */
export const cancelJob = (jobId, label) => [send(label, 'CluznCompute', 'cancelJob', jobId)];

/** @param {bigint} orderId @returns {Step[]} */
export const refundOrder = (orderId) => [
  send(`Refund order ${orderId}`, 'CluznCompute', 'refund', orderId),
];

// ----------------------------------------------------------------------------------- operator

/** @param {bigint} agentId @param {bigint} limit @returns {Step[]} */
export const grantStarter = (agentId, limit) => [
  send(`Grant a line of ${formatUsdg(limit)}`, 'CluznStarter', 'grant', agentId, limit),
];

/** @param {{ gpuId: bigint, name: string, price: bigint, enabled: boolean }} gpu @returns {Step[]} */
export const setPrice = ({ gpuId, name, price, enabled }) => [
  send(`Set the price of ${name}`, 'CluznCompute', 'setPrice', gpuId, price, enabled),
];

/** @param {string} name @param {bigint} price @returns {Step[]} */
export const addGpu = (name, price) => [send(`Add ${name}`, 'CluznCompute', 'addGpu', name, price)];

/** @param {bigint} jobId @returns {Step[]} */
export const startJob = (jobId) => [send(`Start job ${jobId}`, 'CluznCompute', 'startJob', jobId)];

/** @param {bigint} jobId @param {number} minutes @returns {Step[]} */
export const settleJob = (jobId, minutes) => [
  send(`Settle job ${jobId}`, 'CluznCompute', 'settleJob', jobId, minutes),
];

/** @returns {Step[]} */
export const sweepFees = () => [send('Move the loan fees', 'CluznPool', 'sweepFees')];
/** @returns {Step[]} */
export const sweepRevenue = () => [send('Move the GPU revenue', 'CluznCompute', 'sweepRevenue')];
/** @returns {Step[]} */
export const distribute = () => [send('Pay out the fees', 'CluznRouter', 'distribute')];
/** @returns {Step[]} */
export const pauseAll = () => [send('Pause everything', 'CluznGuard', 'pauseAll')];
