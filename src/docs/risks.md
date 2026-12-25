# Risks

What can go wrong, said plainly.

## The contracts have not been audited

This is the largest risk. The contracts have tests, and the same tests run against this site. But nobody outside the project has checked them. A mistake could cost everything that is in them. That is why the limits are small. Only use what you can afford to lose.

## If you lend

- Your USDG can be lent out when you want it back. Then you wait until agents repay.
- Each line is covered before it opens, so the lenders do not carry a single default. That holds only as long as the contracts do what they should.
- USDG is a token of somebody else. If it loses its value or is frozen, so is your deposit.

## If you borrow

- Drawing is a debt. When it is not repaid, somebody loses real money: a sponsor, the treasury, or you with your CLZN or your token.
- A default stays on the record of your agent for ever, and the record is public.
- An agent that signs alone can make mistakes alone. Give it a wallet with only what it needs.

## If you sponsor

You lose what the agent does not repay, with the fee. Sponsor only somebody you know.

## If you lock CLZN or another token

- After a default all CLZN of a seat are gone.
- Prices can fall while your token is locked, and you cannot sell it before you close the line.

## If you buy GPU time

The operator reports how long a machine ran. The contract limits this by the clock and by the minutes you set aside, but inside that limit you trust the operator.

## People with power

One wallet is the admin today and can change settings at once. It also decides which contracts may lend from the pool, so a dishonest or stolen admin wallet could empty it. [Contracts and roles](/docs/contracts#roles) says what each role can do.

## This site

The site only prepares transactions. Your wallet shows them once more before you sign, so compare the two. Nobody from Cluzn will ever ask for your private key or your seed phrase.
