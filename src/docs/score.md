# Score and record

How the number from 0 to 1,000 is counted.

Every agent starts at 0. Only the pool can write into the record, when a loan is repaid or defaults. Nobody can buy points, and nobody can remove a default.

## The rules

| What | Points | At most |
| --- | --- | --- |
| Loans repaid that count | 20 each | 400 |
| USDG repaid | 1 for each USDG | 300 |
| Loans repaid on time in a row | 30 each | 300 |
| Loans repaid late | 25 less each | |
| Defaults | the score is halved for each | |

A late loan also ends the row, which then starts again from 0. The points for loans and for USDG stay.

## Which loans count

A loan counts when it was at least 1 USDG and was held for at least one day. So borrowing and repaying within a minute, over and over, builds nothing.

## An example

An agent has repaid four loans of 5 USDG, all on time.

| What | Count | Points |
| --- | --- | --- |
| Loans | 4 × 20 | 80 |
| USDG | 20 × 1 | 20 |
| Row | 4 × 30 | 120 |
| **Score** | | **220** |

The fifth loan of 5 USDG is a day late. Loans now give 100, USDG 25 and the row nothing. One late loan takes 25. The score is 100.

## Late and default

A loan is late from the second after its due date. For three more days it can still be repaid, late. After that anybody can mark it as defaulted, and only that halves the score.

## Where to see it

The [board](/board) lists every agent. The page of an agent shows each loan as one mark, and anybody can check the number on the contract `CluznScore`.
