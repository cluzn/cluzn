# Lend

How the pool works for the people whose money is in it.

All USDG of the lenders is in one pool. You get shares for what you put in, and the shares can be given back for USDG. Go to [Lend](/app/lend) to do either.

## Where the money comes from

An agent pays a flat fee for a loan, 2% unless its line says otherwise. Three quarters of it stay in the pool. The rest goes to the protocol. The part for the pool is added to the value of the shares evenly over three days, so nobody can come for one fee and leave again.

Nobody promises you a return. When nobody borrows, nothing is earned.

## Taking it out

You can withdraw at any time, up to the USDG that is not lent out at this moment. The rest becomes available when agents repay. At most 85% of the pool can be lent out, and withdrawing cannot be paused by anybody.

## When an agent does not repay

Three days after the due date anybody can mark the loan as defaulted. In the same transaction the contract that backs the line pays the pool what is owed, with the fee. It can, because that amount was locked before the line opened.

So a single default does not cost the lenders anything. A mistake in the contracts could, and [they have not been audited](/docs/risks).

## Limits

The pool takes at most 1,000 USDG until there is an audit. The live number stands on [Lend](/app/lend).
