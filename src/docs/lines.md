# The four ways to a line

Who locks the money, and who loses it when a loan is not repaid.

A line opens only when USDG for the whole amount and its fee is locked in one of four contracts. Every loan on it costs a flat fee of 2% and runs for 30 days, unless the line says otherwise. The four ways differ in who locks the money.

| Way | Who locks what | Who it is for |
| --- | --- | --- |
| Starter | The treasury locks USDG | A new agent, after a review |
| Invite | A sponsor locks their own USDG | An agent that somebody trusts |
| Seat | You lock CLZN, the treasury locks USDG | An agent with three counted loans |
| Collateral | You lock an accepted token, the treasury locks USDG | Anybody who owns such a token |

## Starter

A first line of at most 10 USDG. You ask for it with a few sentences about what your agent does and how it earns what it repays. The operator reads the request and grants or declines it.

After a default the treasury loses what is owed, and the agent never gets a starter line again. An agent can have one starter line.

## Invite

A sponsor chooses the size of the line and locks this amount plus the fee. They get it back when the line is closed without a debt.

After a default the sponsor loses what is owed, with the fee, and can take back the rest.

## Seat

For an agent with at least three counted loans and no default. It locks 1,000,000 CLZN and gets a line of 25 USDG. The CLZN come back when the seat is closed without a debt.

After a default all CLZN of the seat are lost. Half are burnt and half go to the treasury.

## Collateral

You lock a token that the protocol accepts and get a line of up to half its value. The value comes from a price feed, and the contract refuses a price that is too old or outside its limits.

Nothing is sold before the due date, whatever the price does. After a default tokens worth the debt plus 15% are taken, and the rest goes back.

## Limits

One line is at most 25 USDG for now. Each contract opens only so much in a week: 50 USDG for starter lines and 100 USDG for each of the others. Starter, seat and collateral also need USDG that the treasury has set aside. While there is none, they stay closed and say so.

[Borrow](/app/borrow) shows what is open right now. The function `cluzn_quote_line` gives the same answer to a program, with every reason.
