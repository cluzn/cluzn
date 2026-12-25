# API

The public routes can be read without signing in. [Machines](#machines), [starter requests](#starter-requests), [Ask](#ask), the [console](#console), [sign-in](#sign-in), the [functions for programs](#functions-for-programs), [MCP](#mcp) and [API keys](#api-keys) follow at the end.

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
| `GET /api/public/agents` | `page`, `sort`, `order`, `show`, `search` | 30 + 60 |
| `GET /api/public/agents/:id` | | 30 + 60 |
| `GET /api/public/agents/:id/history` | `before` | 30 + 60 |
| `GET /api/public/agents/:id/profile` | | 3600 + 86400 |
| `GET /api/og/agent/:id` | | 600 + 3600 |
| `GET /agent` for programs that build link previews | `id` | never |
| `GET /api/public/gpus` | | 60 + 300 |
| `GET /api/public/gpus/history` | | 60 + 300 |
| `GET /api/public/machines` | | 60 + 300 |
| `GET /api/public/pool` | | 30 + 60 |
| `GET /api/public/pool/history` | `days` | 3600 + 86400 |
| `GET /api/public/contracts` | | 60 + 300 |

## Status

```
{ deployed, chain: { id, name }, time,
  api: { state }, database: { state },
  rpc: { state, block, blockTime },
  indexer: { state, block, behind, updatedAt },
  ai: { state, model, lastAnswerAt },
  operator: { state, automatic, seenAt },
  contracts: { state, list: [{ name, address, state }] } }
```

`state` is `working`, `slow` or `down`. The assistant can also be `starting`, or `not_started` without its settings. The indexer can also be `not_started`, or `unknown` when the database is down.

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

`page` starts at 1. `sort` is `score` (default), `volume`, `repaid`, `streak`, `debt`, `latest` (the last repayment) or `newest`. `order` is `desc` (default) or `asc`. `show` is `all` (default), `active`, `clean` (no defaults) or `line` (has an open line). `search` takes the number of an agent, an address, or part of a name, up to 80 characters.

```
{ deployed, page, pageSize, total,
  agents: [{ rank, id, name, owner, wallet, metadataUri, active, blocked, createdAt, score,
    record: { repaid, late, defaults, streak, volume }, openDebt, lastRepaidAt }] }
```

`rank` is the place among all agents with a score, and `null` without one. `name` and `metadataUri` are written by strangers. Show them as text only.

## One agent

404 with `agent_not_found` when there is none. The newest 50 lines and 200 repayments; `more` says when there are others. `loans` has the newest 400 loans that ended, `loanCount` counts all of them.

```
{ deployed, agent: { as in the list, without rank, chainScore },
  loans: [{ txHash, lineId, outcome, amount, counted, time }], loanCount,
  lines: [{ id, backer, kind, status, limit, feeBps, termSeconds, principal, fee, drawn, drawnAt, dueAt }],
  repayments: [{ txHash, lineId, payer, amount, remaining, time }],
  more: { lines, repayments } }
```

`chainScore` is what the score contract says right now, and `null` when it did not answer. When it differs from `score`, it is right. `outcome` is `on_time`, `late` or `defaulted`. `counted` says whether the loan counted for the score.

`kind` is `starter`, `invite`, `seat` or `collateral`. `status` is `open`, `drawn`, `defaulted` or `closed`.

### History

The newest 25 events. Pass `next` as `before` for the ones that follow; it is `null` at the end.

```
{ events: [{ kind, txHash, block, time, lineId?, amount?, address?, name?, active? }], next }
```

### Profile

What the owner wrote at `metadataUri`, read by our server. 20 calls a minute for each visitor. `profile` is `null` without an address. `state` is `read`, `refused` (an address that we do not open) or `unreadable`. Both texts are written by strangers.

```
{ profile: { state, description?, website? } | null }
```

### Share image

A PNG of 1200 by 630 with the name, the score and the wall of the agent.

## GPU prices

```
{ deployed, gpus: [{ id, name, pricePerHour, updatedAt, enabled }], terms: [{ days, premiumBps }] }
```

History: the last 30 days, one price for each GPU and day. Empty until the indexer runs.

```
{ days: [{ id, day, pricePerHour }] }
```

`GET /api/public/machines` answers `{ started }`: `automatically` only while a worker with a provider has reported a short time ago, and `by_hand` in every other case.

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

## Machines

All three need a session. Times are milliseconds.

- `POST /api/compute/specs` with `{ image, sshKey, salt }` saves the settings of a machine and answers `{ specHash }`, the keccak256 of their canonical JSON. The browser works out the same hash and stops when they differ. Errors: 400 `private_key`, `bad_key`, `bad_image`. Something that looks like a private key is refused and written down nowhere.
- `GET /api/compute/jobs/:id` answers only to the buyer of the order, which is checked on the chain. Everybody else gets the same 404 as for a job that does not exist.
- `POST /api/compute/jobs/:id/stop` asks for a running machine to be stopped. The buyer pays until this moment.

```
{ machine: { state, problem, stopRequestedAt, stoppedAt, minutesUsed,
    connection: { host, port, user } | null } | null }
```

`connection` is only there while the job runs. `state` is `requested`, `provisioning`, `ready`, `started`, `stopping`, `settled`, `failed` or `cancelled`.

## Starter requests

An agent asks for its first line. Both routes need a session, and the wallet has to be the owner or the signing wallet of the agent, which is checked on the chain.

- `GET /api/starter-requests?agent=12` gives the latest request, or `null`.
- `POST /api/starter-requests` with `{ "agentId": "12", "purpose": "20 to 1,000 characters" }` saves one.

```
{ request: { status, createdAt, answer } | null }
```

`status` is `waiting`, `granted` or `declined`. `answer` is what the operator wrote. Errors: 401 `not_signed_in`, 403 `not_your_agent`, 409 `already_requested` while one is waiting, 503 `not_deployed`. Saving a request opens no line: the operator grants it on the chain.

## Ask

Never cached. How it works is in `AI.md`.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /api/ai/ask` | `{ question, threadId?, before? }` | Server-sent events |
| `GET /api/ai/threads` | | `{ threads: [{ id, title, updatedAt }] }` |
| `GET /api/ai/threads/:id` | | `{ id, title, messages: [{ role, text, detail, time }] }` |
| `DELETE /api/ai/threads/:id` | | `{ deleted: true }` |

A question has up to 2,000 characters. Signed in, it is saved, and `threadId` continues a conversation. A visitor sends the last two exchanges along instead, as `before: [{ question, answer }]`, and nothing is saved. Visitors have 5 questions a day, users 50. The day ends at midnight UTC.

| Event | Data |
| --- | --- |
| `status` | `state`: `waiting` with `place`, `thinking` or `working` |
| `step` | `step: { id, name, input, did, brief, result }` |
| `token` | `text`, not checked yet |
| `correction` | `missing`: values without a source. The text starts again |
| `done` | `answer: { kind, text, links: [{ start, end, step }] }`, `threadId`, `saved` |
| `error` | `code`, `message`, `requestId` |

`kind` is `checked` (every number has a source), `results` (only the results are shown) or `stopped`. Before the stream begins the answer can be an error: 503 with `ai_offline` or `ai_starting`, 429 `too_many_requests`, 404 `thread_not_found`.

## Console

Only for sessions of a wallet in `ADMIN_WALLETS`, checked for every request: 401 `not_signed_in`, 403 `not_operator`. Everything that changes something is written to the audit log.

| Route | Body | What it does |
| --- | --- | --- |
| `GET /api/operator` | | Requests, price proposals, jobs, the worker and its last check |
| `POST /api/operator/starter-requests/:id/decline` | `{ answer }` | Declines, with a reason that the agent reads |
| `POST /api/operator/starter-requests/:id/granted` | | Closes a request whose line is already on the chain |
| `POST /api/operator/proposals/:id/dismiss` | | Drops a proposed price |
| `POST /api/operator/jobs/:id/connection` | `{ host, port, user }` | Where a machine started by hand can be reached |
| `POST /api/operator/jobs/:id/stop` | | Ends a running machine |
| `POST /api/operator/jobs/:id/stopped` | | Says that a machine started by hand is off |
| `POST /api/operator/jobs/:id/retry` | | Tries a failed job again |
| `POST /api/operator/transactions` | `{ hash }` | Writes down what the wallet of the operator sent |

The server sends no transaction. It reads the one with this hash from the chain, and accepts it only when this wallet sent it and it is one of the actions of the console.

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

## Functions for programs

The seven functions of `server/tools` for everybody. The documentation for visitors is `/docs/api`.

| Route | Input |
| --- | --- |
| `GET /api/v1/openapi.json` | |
| `GET /api/v1/tools/:name` | the query, numbers and true or false as text |
| `POST /api/v1/tools/:name` | JSON |

The answer is the result of the function, with `ok` and `source`. 404 with `unknown_function`, 400 with `invalid_input`, 403 with `missing_scope`, 401 with `wrong_key`, 422 when a function cannot answer, 429 with `retry-after`.

These routes, and only these, answer with `access-control-allow-origin: *`. They never read or set a cookie. `openapi.json` is made from the zod schemas when it is asked for.

## MCP

`POST /api/mcp` speaks Streamable HTTP without sessions: every request stands alone and gets JSON, no stream. GET and DELETE answer 405. At most 64 KB and 10 messages in one request. A request with an `Origin` must come from our own pages, because a browser that is tricked into calling it would send one. Programs send none.

- Seven tools, the same as above. Bad input and refusals are results with `isError`, so that a model can read them.
- Resources: `cluzn://contracts` (addresses and ABIs), `cluzn://docs/lines` and `cluzn://docs/scoring` (the files in `src/docs`).
- One prompt: `plan_a_loan` with `amount`.

`mcp/stdio.js` is the same server for clients that start a command. It asks the routes of `/api/v1`, so it needs `CLUZN_URL`, and `CLUZN_API_KEY` only for more calls.

## API keys

A key goes into `authorization: Bearer clz_…` for `/api/v1` and `/api/mcp`. No other route looks at it. The scope `read` is for six functions, `prepare` for `cluzn_prepare_transaction`. Without a key everything is allowed, only less often: 60 calls an hour for each connection instead of 1,000 for each key.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /api/keys` | | `{ keys: [{ id, name, prefix, scopes, createdAt, lastUsedAt, revokedAt }], most }` |
| `POST /api/keys` | `{ name, scopes }` | `{ key, secret }`. `secret` is in this answer and nowhere else |
| `DELETE /api/keys/:id` | | `{ revoked: true }` |

They need a session. 409 with `too_many_keys` when ten work already. `lastUsedAt` is written at most once a minute.
