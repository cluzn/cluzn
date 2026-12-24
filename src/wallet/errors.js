// Turns what wallets, the network and our contracts say into one plain sentence.
import { toFunctionSelector } from 'viem';

export const CANCELLED = 'You cancelled it. Nothing was sent.';

/**
 * Every error of every contract in abi/, by its signature. A test keeps the two the same.
 * @type {Record<string, string>}
 */
export const SENTENCES = {
  // Every contract
  'BadValue()': 'The contract does not accept one of these values. Check the amount.',
  'ZeroAddress()': 'An address is missing.',
  'EnforcedPause()': 'This part of Cluzn is paused right now. Repaying and withdrawing stay open.',
  'ExpectedPause()': 'This is only possible while the contract is paused.',
  'ReentrancyGuardReentrantCall()': 'The contract is already busy with this. Try again.',
  'SafeERC20FailedOperation(address)': 'The token transfer did not work. Check your balance.',
  'AccessControlUnauthorizedAccount(address,bytes32)': 'This wallet is not allowed to do that.',
  'AccessControlBadConfirmation()': 'A role can only be given up by the wallet that has it.',

  // Agents
  'NotOwner()': 'Only the owner of this agent can do that.',
  'NotProposed()': 'This wallet was not proposed for the agent.',
  'UnknownAgent()': 'There is no agent with this number.',
  'WalletTaken()': 'This wallet already belongs to an agent.',

  // Pool and lines
  'AgentNotAllowed()': 'This agent cannot borrow. It is switched off or blocked.',
  'NotAgentWallet()': 'Only the wallet of the agent can draw this line.',
  'WrongStatus(uint8)': 'The line has changed in the meantime. Load the page again.',
  'OverLimit()': 'The amount is outside the limit of this line.',
  'NotEnoughLiquidity()': 'The pool does not have that much free right now. Try a smaller amount.',
  'NotDueYet(uint256)': 'The loan is not that late yet.',
  'NotBacker()': 'Only the backer of this line can do that.',
  'BackerDidNotPay()': 'The backer of this line did not pay the pool.',
  'ERC4626ExceededMaxDeposit(address,uint256,uint256)':
    'The pool does not take that much right now. Try a smaller amount.',
  'ERC4626ExceededMaxMint(address,uint256,uint256)':
    'The pool does not take that much right now. Try a smaller amount.',
  'ERC4626ExceededMaxWithdraw(address,uint256,uint256)':
    'That is more than you can withdraw right now. Part of the pool is lent out.',
  'ERC4626ExceededMaxRedeem(address,uint256,uint256)':
    'That is more than you can withdraw right now. Part of the pool is lent out.',

  // The four ways to a line
  'OnlyPool()': 'Only the pool can do that.',
  'NotEnoughCoverage(uint256,uint256)': 'There is not enough money set aside to back this line.',
  'EpochLimitReached()': 'All lines for this period are taken. Try again in the next one.',
  'NotYours()': 'This belongs to another wallet.',
  'AlreadyActive()': 'This agent already has a starter line.',
  'HasDefaulted()': 'This agent did not repay an earlier loan, so it gets no starter line.',
  'AlreadySeated()': 'This agent already has a seat.',
  'NeedsMoreHistory()': 'This agent needs more repaid loans, and no default, to get a seat.',
  'AssetNotAccepted()': 'This token is not accepted as collateral.',
  'TokenCapReached()': 'No more of this token is accepted as collateral right now.',
  'LoanToValueTooHigh(uint256)':
    'The collateral is not worth enough for this line. Add more of it.',
  'NothingToSettle()': 'There is nothing left to settle.',

  // Prices
  'NoFeed()': 'There is no price for this token.',
  'StalePrice()': 'The last price of this token is too old. Try again later.',
  'PriceOutOfRange()': 'The price of this token looks wrong, so it is not used.',
  'SequencerDown()': 'The network was down a moment ago. Prices are used again in a while.',

  // GPU time
  'GpuUnavailable()': 'This GPU or this length is not sold right now.',
  'NotBuyer()': 'Only the buyer of this order can do that.',
  'NotEnoughMinutes()': 'This order does not have that many minutes left.',
  'OrderClosed()': 'This order is closed.',
  'OrderExpired()': 'This order has expired.',
  'PriceTooOld()': 'The price of this GPU is too old to sell at. Try again later.',
  'PriceMoved(uint256)': 'The price went up while you were looking. Check the new price.',
  'PriceCooldown()': 'The price was changed only recently. It has to wait.',
  'StepTooLarge()': 'The price cannot change that much at once.',
  'StillRunning()': 'A job is still running on this order.',
  'WrongJobStatus()': 'The job has changed in the meantime. Load the page again.',

  // Fees and burning
  'TooSoon()': 'It is too early for that. Try again later.',
  'TooSmall()': 'The amount is still too small.',
  'TargetsMissing()': 'The contract does not know yet where to send the money.',
  'RouterNotAllowed()': 'This exchange is not allowed.',
  'SwapFailed()': 'The exchange refused the trade.',
  'SpentTooMuch()': 'The exchange took more than it was allowed to.',
  'TooLittleReceived(uint256)': 'The trade would give too little back.',

  // Tokens
  'ERC20InsufficientBalance(address,uint256,uint256)': 'There are not enough tokens in the wallet.',
  'ERC20InsufficientAllowance(address,uint256,uint256)':
    'The contract may not take that many tokens yet. Allow the amount first.',
  'ERC20InvalidApprover(address)': 'This wallet cannot allow token transfers.',
  'ERC20InvalidReceiver(address)': 'Tokens cannot be sent to this address.',
  'ERC20InvalidSender(address)': 'Tokens cannot be sent from this address.',
  'ERC20InvalidSpender(address)': 'This address cannot be allowed to take tokens.',
  'ERC2612ExpiredSignature(uint256)': 'The signed permission has expired. Sign a new one.',
  'ERC2612InvalidSigner(address,address)': 'The permission was signed by another wallet.',
  'InvalidAccountNonce(address,uint256)': 'The signed permission was already used. Sign a new one.',
  'ECDSAInvalidSignature()': 'The signature is not valid.',
  'ECDSAInvalidSignatureLength(uint256)': 'The signature is not valid.',
  'ECDSAInvalidSignatureS(bytes32)': 'The signature is not valid.',
  'InvalidShortString()': 'The text is not valid.',
  'StringTooLong(string)': 'The text is too long.',

  // Timelock
  'FailedCall()': 'The planned change could not be carried out.',
  'TimelockInsufficientDelay(uint256,uint256)': 'The waiting time is too short.',
  'TimelockInvalidOperationLength(uint256,uint256,uint256)': 'The planned change is incomplete.',
  'TimelockUnauthorizedCaller(address)': 'This wallet is not allowed to do that.',
  'TimelockUnexecutedPredecessor(bytes32)': 'Another planned change has to go first.',
  'TimelockUnexpectedOperationState(bytes32,bytes32)':
    'The planned change is not ready, or it is already done.',
};

/** @type {Map<string, string>} */
const BY_SELECTOR = new Map(
  Object.entries(SENTENCES).map(([signature, sentence]) => [
    toFunctionSelector(/** @type {`function ${string}`} */ (`function ${signature}`)),
    sentence,
  ]),
);

/** An error with a sentence that was already written for the visitor. */
export class PlainError extends Error {
  /** @param {string} text @param {'failed' | 'rejected'} [kind] */
  constructor(text, kind = 'failed') {
    super(text);
    this.name = 'PlainError';
    this.kind = kind;
  }
}

/** The error and everything it was caused by. @param {unknown} error @returns {any[]} */
function chainOf(error) {
  const all = [];
  let next = /** @type {any} */ (error);
  // Some wallets answer with an error that is its own cause.
  while (next && typeof next === 'object' && all.length < 12 && !all.includes(next)) {
    all.push(next);
    next = next.cause ?? next.data?.originalError;
  }
  return all;
}

/** What a contract answered when it refused, as hex. @param {any[]} errors @returns {string | null} */
function refusalOf(errors) {
  for (const { raw, data } of errors) {
    for (const value of [raw, data, data?.data]) {
      if (typeof value === 'string' && /^0x[0-9a-f]{8}/i.test(value)) return value.toLowerCase();
    }
  }
  return null;
}

/**
 * @param {unknown} error
 * @returns {{ kind: 'rejected' | 'failed', text: string }} rejected: the visitor said no, nothing is wrong
 */
export function explain(error) {
  if (error instanceof PlainError) return { kind: error.kind, text: error.message };
  const errors = chainOf(error);
  const has = (/** @type {(error: any) => boolean} */ test) => errors.some(test);
  /** @param {string} text @returns {{ kind: 'failed', text: string }} */
  const failed = (text) => ({ kind: 'failed', text });

  if (
    has(
      ({ code, name }) => code === 4001 || code === 5000 || name === 'UserRejectedRequestError',
    ) ||
    has(({ message }) => /user (rejected|denied|cancell?ed)/i.test(message ?? ''))
  ) {
    return { kind: 'rejected', text: CANCELLED };
  }
  const refusal = refusalOf(errors);
  if (refusal) {
    return failed(
      BY_SELECTOR.get(refusal.slice(0, 10)) ??
        'The contract refused this, and did not say why in a way we know. Nothing was sent.',
    );
  }
  if (has(({ code }) => code === -32002)) {
    return failed('Your wallet is already asking you something. Open it and answer first.');
  }
  if (has(({ name }) => name === 'InsufficientFundsError')) {
    return failed('There is not enough ETH in the wallet for the network fee.');
  }
  if (has(({ name }) => /Revert/.test(name ?? ''))) {
    return failed('The contract refused this. Nothing was sent.');
  }
  if (has(({ name }) => /^(HttpRequest|Timeout|WebSocketRequest)Error$/.test(name ?? ''))) {
    return failed('The network did not answer. Try again in a moment.');
  }
  if (has(({ name }) => name === 'ApiError')) return failed(errors[0].message);
  return failed('Your wallet reported a problem. Look into it before you try again.');
}
