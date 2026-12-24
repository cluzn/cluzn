# API

The public routes can be read without signing in. [Starter requests](#starter-requests) and [sign-in](#sign-in) are at the end.

- Amounts are strings of base units: USDG has 6 decimals, CLZN has 18. Block numbers and ids are strings too.
- Times are ISO 8601 in UTC.
- `deployed` is `false` until every contract has an address. Lists are empty when there is nothing, never filled with examples.
- An error is `{ "error": { "code", "message", "requestId" } }`. Unknown query fields give 400.
- "Cache" is how many seconds Vercel answers by itself, and how many more it may send the old answer while it fetches a new one.

| Route | Query | Cache |
| --- | --- | --- |
| `GET /api/health` | | none |
| `GET /api/public/status` | | 15 + 30 |
| `GET /api/public/events` | | 30 + 60 |
| `GET /api/public/agents` | `page`, `sort`, `search` | 30 + 60 |
| `GET /api/public/agents/:id` | | 30 + 60 |
| `GET /api/public/gpus` | | 60 + 300 |
| `GET /api/public/pool` | | 30 + 60 |
| `GET /api/public/pool/history` | `days` | 3600 + 86400 |
| `GET /api/public/contracts` | | 60 + 300 |

## Status

```
{ deployed, chain: { id, name }, time,
  api: { state }, database: { state },
  rpc: { state, block, blockTime },
  indexer: { state, block, updatedAt } }
```

`state` is `working`, `slow` or `down`. The indexer can also be `not_started`, or `unknown` when the database is down.

## Events

The newest 20, newest first.

```
{ deployed, events: [{ kind, txHash, block, time, agentId?, amount?, minutes? }] }
```

| `kind` | Has |
| --- | --- |
| `loan_drawn`, `loan_repaid`, `line_opened` | `agentId`, `amount` in USDG |
| `gpu_bought` | `minutes` |
| `clzn_burned` | `amount` in CLZN |

## Agents

`page` starts at 1. `sort` is `score` (default), `volume`, `repaid`, `streak` or `newest`. `search` takes the number of an agent, an address, or part of a name, up to 80 characters.

```
{ deployed, page, pageSize, total,
  agents: [{ id, name, owner, wallet, metadataUri, active, blocked, createdAt, score,
    record: { repaid, late, defaults, streak, volume }, openDebt, lastRepaidAt }] }
```

`name` and `metadataUri` are written by strangers. Show them as text only.

## One agent

404 with `agent_not_found` when there is none. The newest 50 lines and 200 repayments; `more` says when there are others.

```
{ deployed, agent: { as in the list },
  lines: [{ id, backer, kind, status, limit, feeBps, termSeconds, principal, fee, drawn, drawnAt, dueAt }],
  repayments: [{ txHash, lineId, payer, amount, remaining, time }],
  more: { lines, repayments } }
```

`kind` is `starter`, `invite`, `seat` or `collateral`. `status` is `open`, `drawn`, `defaulted` or `closed`.

## GPU prices

```
{ deployed, gpus: [{ id, name, pricePerHour, updatedAt, enabled }], terms: [{ days, premiumBps }] }
```

## Pool

Read from the chain, all numbers from the same block. `pool` is `null` before the contracts are deployed.

```
{ deployed, pool: { totalAssets, idle, principal, utilizationBps, lockedProfit, depositCap,
    sharePrice, lineCount, agentCount, paused, block } }
```

History: `days` from 1 to 365, 90 by default, oldest first.

```
{ deployed, days: [{ day, totalAssets, principal, utilizationBps, sharePrice }] }
```

## Contracts

Only contracts that have an address.

```
{ deployed, chain: { id, name }, contracts: [{ name, address, explorer }] }
```

## Starter requests

An agent asks for its first line. Both routes need a session, and the wallet has to be the owner or the signing wallet of the agent, which is checked on the chain.

- `GET /api/starter-requests?agent=12` gives the latest request, or `null`.
- `POST /api/starter-requests` with `{ "agentId": "12", "purpose": "20 to 1,000 characters" }` saves one.

```
{ request: { status, createdAt, answer } | null }
```

`status` is `waiting`, `granted` or `declined`. `answer` is what the operator wrote. Errors: 401 `not_signed_in`, 403 `not_your_agent`, 409 `already_requested` while one is waiting, 503 `not_deployed`. Saving a request opens no line: the operator grants it on the chain.

## Sign-in

Never cached. Requests that change something must come from our own pages. How it works is in `SECURITY.md`.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /api/auth/nonce` | `{ address }` | `{ nonce, issuedAt, expirationTime }` |
| `POST /api/auth/verify` | `{ message, signature }` | `{ address, expiresAt }` and the session cookie |
| `GET /api/auth/me` | | `{ address, expiresAt }`, both `null` when nobody is signed in |
| `POST /api/auth/logout` | | `{ address: null }`. Also fine without a session |
| `POST /api/auth/logout-all` | | `{ address: null }`. Ends the sessions of this wallet on all devices |

| Error | Status | When |
| --- | --- | --- |
| `bad_message` | 400 | It is not a sign-in message |
| `sign_in_refused` | 401 | Another site, network, time or wording |
| `nonce_used` | 401 | Used before, too old, or for another wallet |
| `wrong_signature` | 401 | Signed by somebody else |
| `not_signed_in` | 401 | The route needs a session |
| `chain_unavailable` | 503 | The signature of a contract wallet could not be checked |
