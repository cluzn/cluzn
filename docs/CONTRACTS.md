# Cluzn contracts

Solidity 0.8.28, optimizer on with 200 runs, EVM version cancun, OpenZeppelin 5.4.0. Chain: Robinhood Chain, 4663 mainnet, 46630 testnet.

These contracts have been compiled and tested (113 checks plus 900 random operations) but **not audited by a third party**. Keep the caps small until they are.

## What each one does

| Contract | Job | Main functions |
| --- | --- | --- |
| CluznToken | CLZN, fixed supply of 1,000,000,000, no owner | standard ERC-20, burn, permit |
| CluznRegistry | Agent identity: owner, signing wallet, profile | `register`, `proposeWallet`, `acceptWallet`, `setProfile` |
| CluznScore | Repayment record and 0 to 1000 score, written only by the pool | `scoreOf`, `record` |
| CluznPool | ERC-4626 vault for lenders and the loan book | `deposit`, `withdraw`, `draw`, `repay`, `markDefault`, `sweepFees` |
| CluznStarter | Small first lines covered by the treasury, granted after review | `grant`, `revoke` |
| CluznInvite | A sponsor vouches with their own USDG | `invite`, `close`, `claimRefund` |
| CluznSeats | Lock CLZN for a larger line, after three counted loans | `openSeat`, `closeSeat` |
| CluznPriceBook | Checked Chainlink prices, fails closed | `price`, `valueOf` |
| CluznCollateral | Lock an accepted token and open a line at up to 50% of value | `quote`, `open`, `close`, `settle` |
| CluznCompute | Prepaid GPU minutes held in escrow | `quote`, `buy`, `requestJob`, `cancelJob`, `refund`, `startJob`, `settleJob` |
| CluznStaking | Stake CLZN, earn USDG from fees over 7 days | `stake`, `unstake`, `claim` |
| CluznRouter | Splits protocol USDG: 50% stakers, 20% burn, 30% treasury | `distribute` |
| CluznBurner | Buys CLZN and burns it | `buyAndBurn` |
| CluznGuard | One button that pauses everything, cannot unpause | `pauseAll`, `pauseOne` |
| CluznTimelock | Admin after launch, 48 hour delay | `schedule`, `execute` |
| CluznLens | Read-only screens for the website | `poolView`, `agentPage`, `agentView`, `accountView`, `gpuList` |

## How a line works

1. A backing contract (Starter, Invite, Seats or Collateral) locks USDG for the full limit plus the fee, then opens a line in the pool.
2. Only the agent's wallet can `draw`. One loan at a time, flat fee (2% by default), 30 days by default.
3. Anyone can `repay`. When the debt reaches zero the score is updated and the line can be drawn again.
4. Three days after the due date anyone can call `markDefault`. The backing contract pays the pool in the same transaction, so lenders do not carry the loss.

A loan builds the score only if it is at least 1 USDG and was held for at least one day.

Score: up to 400 for loans repaid (20 each), up to 300 for dollars repaid (1 per USDG), up to 300 for the current on-time streak (30 each), minus 25 per late loan, then halved for every default.

## Things the interface must respect

- Withdrawals are limited to money that is not lent out. Always read `maxWithdraw` and `maxRedeem`.
- Fees earned by lenders unlock over three days. Do not show locked profit as withdrawable.
- `invite`, `openSeat` and `buy` take a maximum amount. Always pass the quoted amount, never the maximum integer.
- Approve only the exact amount needed.
- Repay, withdraw, unstake, close, cancel and refund keep working while the protocol is paused.
- GPU prices older than 24 hours stop new purchases (`PriceTooOld`).
- Errors are custom Solidity errors. Decode them with the ABI and show a plain sentence.

## Known limits

- Starter, Seats and Collateral can only open lines while their contract holds free USDG coverage.
- Seats: a seat must be worth several times its line, or defaulting on purpose pays. Update `seatSize` when the CLZN price moves.
- Collateral: there is no liquidation before the due date. If the token falls by more than half, the treasury's coverage takes the difference.
- Compute: the operator reports minutes used. The contract caps them by the clock and by the minutes held, but the buyer still trusts the operator inside that cap.
