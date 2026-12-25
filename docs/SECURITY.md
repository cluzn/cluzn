# Security

What we protect, who could attack it, and what stops them at every way in. The contracts have **not been audited** by anybody outside. This is our own review.

## Report a problem

Do not open a public issue for something that can be used to take money or read private data. Send it privately to whoever gave you access to this repository, or, once it is on GitHub, through "Report a vulnerability" on its Security page.

An address for the public is **still to be decided by the operator** and has to be on the site before launch. None is written here, because a made-up address would swallow real reports.

A good report says what you did, what happened and what should have happened. An address, a transaction or a request id helps. Never send a private key, a seed phrase or a session cookie, not even your own. Please test on the local chain (`npm run test:contracts`) and not with the money of other people.

What we do with it: if money is at risk the guardian pauses all contracts on `/operator`. That stops everything new and leaves repaying and withdrawing open.

## What we protect

| What | Where it is | Who loses when it breaks |
| --- | --- | --- |
| Money of lenders, sponsors, buyers and stakers | In the contracts, never on our server | They do |
| Admin, scoreAdmin, guardian and operator wallets | In the wallets of the operator. No key is in this repository, the database or on Vercel | Everybody |
| Sessions | A random token in a cookie, its hash in the database | One user: conversations, API keys, connections of machines. Never money |
| Private details of machines | Image, public SSH key and address, the address encrypted with `FIELD_KEY` | One buyer |
| Database | Neon, reached as `cluzn_app` | Everybody who signed in |
| Secrets of the server | `.env` on the computer of the operator, settings on Vercel | Depends, see below |
| The site itself | Vercel, built from this repository | Everybody who signs what it shows |

What each secret would give away:

| Secret | Somebody who has it can |
| --- | --- |
| `DATABASE_URL` | read and change rows of the app. Tokens and API keys in it are hashes, addresses of machines are encrypted |
| `DATABASE_URL_OWNER` | do everything with the database |
| `SESSION_SECRET` | link a visitor counter to an IP address by trying all of them. It cannot make a session |
| `FIELD_KEY` | read where machines are, together with the database |
| `AI_GATEWAY_SECRET` | use the model on the computer of the operator |
| `COMPUTE_API_KEY` | rent and stop machines on the account of the operator |
| `RPC_URL` | use up the quota of the RPC |
| `OPERATOR_PRIVATE_KEY` | only on the test network: start and settle jobs. Not used on mainnet |

## Who could attack

| Who | What they have | What they want |
| --- | --- | --- |
| A stranger | A browser, many addresses, a script | Take the site down, use the model for nothing, read what is not theirs |
| Another site | A visitor who is signed in here | Do something in their name |
| A borrower | An agent, USDG, patience | Money without paying back, a better score, a seat |
| A buyer of GPU time | An order, an image, an SSH key | Machines for nothing, a way into the account of the provider |
| Whoever names an agent | 48 letters and a link that everybody sees | Run code in a browser, talk the assistant into something, reach our network |
| A user of ours | A session | Threads, keys and machines of others, the console |
| A broken or lying service | The RPC, the API, the model, Reown | Make somebody sign the wrong thing |
| The author of a package | Code in our build | Everything |
| The operator | Every role | Nobody stops them from pausing. Changes of the rules go through the timelock once it is the admin, **which is not done yet** |

## Every way in

The API has these routes and no others. `test/unit/attacks/routes.test.js` compares this list with the code. All of them have a limit, except `/api/health`.

| Way in | Who may | What stops everybody else |
| --- | --- | --- |
| `GET /api/health` | Everybody | Does nothing and reads nothing |
| `GET /api/public/status`, `GET /api/public/contracts`, `GET /api/public/events`, `GET /api/public/agents`, `GET /api/public/agents/:id`, `GET /api/public/agents/:id/history`, `GET /api/public/pool`, `GET /api/public/pool/history`, `GET /api/public/gpus`, `GET /api/public/gpus/history`, `GET /api/public/machines` | Everybody | All of it is on the chain anyway. Input is checked, values are parameters of the statement |
| `GET /api/public/agents/:id/profile` | Everybody | Fetches an address that a stranger chose: see "What owners write about their agents" |
| `GET /api/og/agent/:id` | Everybody | A number in, a picture out. The name becomes pixels |
| `GET /agent` | Programs that build link previews, by their name. People get the real page | A number in, a few words out. The name is escaped, and the answer allows no script |
| `POST /api/auth/nonce` | Our pages | Bound to one address for five minutes, 30 in ten minutes |
| `POST /api/auth/verify` | Our pages | See "Sign-in" |
| `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/logout-all` | Our pages | Only about the session of the cookie |
| `GET /api/ai/threads`, `GET /api/ai/threads/:id`, `DELETE /api/ai/threads/:id` | Signed in | The user is part of every statement. A foreign id gives the same 404 as one that does not exist |
| `GET /api/keys`, `POST /api/keys`, `DELETE /api/keys/:id` | Signed in | The same |
| `POST /api/compute/specs` | Signed in | Image and key are checked again on the server |
| `GET /api/compute/jobs/:id`, `POST /api/compute/jobs/:id/stop` | The buyer | The chain is asked who bought the order, not our database |
| `GET /api/starter-requests`, `POST /api/starter-requests` | Signed in, for an agent of theirs | The chain is asked who controls the agent |
| `GET /api/operator`, `POST /api/operator/starter-requests/:id/decline`, `POST /api/operator/starter-requests/:id/granted`, `POST /api/operator/transactions`, `POST /api/operator/proposals/:id/dismiss`, `POST /api/operator/jobs/:id/connection`, `POST /api/operator/jobs/:id/stop`, `POST /api/operator/jobs/:id/stopped`, `POST /api/operator/jobs/:id/retry` | Wallets in `ADMIN_WALLETS` | Asked on every request. A valid session of another wallet is 403. Nothing here moves money |
| `POST /api/ai/ask` | Everybody | Five questions a day without signing in, two open at the same time, a queue of ten |
| `GET /api/v1/openapi.json`, `GET /api/v1/tools/:name`, `POST /api/v1/tools/:name`, `POST /api/mcp` | Every program | See "Programs of other people" |

Other ways in:

| Way in | Who may | What stops everybody else |
| --- | --- | --- |
| Pages | Everybody | The headers below. Text of strangers never becomes markup |
| `POST /chat`, `GET /health` on the gateway of the model | Our API | A signature over time, nonce and body, good once and for a minute. What was signed before the gateway started is refused |
| Ports of Ollama, Postgres, the worker | Nobody from outside | Ollama listens on this computer only. The worker opens no port except the gateway |
| Events of the chain, read by the indexer | Everybody who sends a transaction | Only our addresses are read. Names are data |
| An answer of a GPU provider | The provider | No redirects, a time limit, checked before it is used. A connection has to be an address and nothing that a shell could read |
| A commit | Whoever has this repository | A check for keys before every commit, the same again in CI, actions pinned to a commit, a token that may only read |

## The pages

`server/headers.js` holds the headers. `vercel.json` has a copy, and a test compares the two.

Scripts come only from our own files: no inline scripts, no `eval`. Nobody may put the site into a frame. Styles may be inline, because the wallet window writes its own style elements.

These other hosts are allowed, and nothing else:

| Host | For | Why |
| --- | --- | --- |
| `https://rpc.testnet.chain.robinhood.com` | connect | Reads Robinhood Chain testnet from the browser |
| `https://rpc.mainnet.chain.robinhood.com` | connect | Reads Robinhood Chain mainnet from the browser |
| `https://api.web3modal.org` | connect, images | Reown AppKit: list of wallets and their icons |
| `https://rpc.walletconnect.org` | connect | Reown AppKit: account details of the connected wallet. Also the second address for reading the chain, when the public one does not answer |
| `wss://relay.walletconnect.org` | connect | WalletConnect: carries the encrypted messages to a phone wallet |
| `https://verify.walletconnect.org` | frame | WalletConnect: tells the wallet which site is asking |

Left out on purpose: `pulse.walletconnect.org` (analytics), `secure.walletconnect.org` (email login), `fonts.reown.com` (we have our own fonts), `echo.walletconnect.com` (push messages) and the Coinbase hosts. Those features are off.

The built site was opened with these headers: the wallet window, its list and pictures, the relay and the code for phones all work, and nothing that is needed gets blocked. AppKit still tries to send some statistics to `pulse.walletconnect.org` although they are turned off. The headers stop that, and the browser writes it to the console. A finished connection with a real phone wallet has not been tried yet.

The settings in the Reown dashboard win over the ones in the code. `src/wallet/appkit.js` turns email, social login, swaps and on-ramp off a second time after loading, so that a click in the dashboard cannot bring them back.

## Sign-in

Signing in proves that somebody controls a wallet (EIP-4361). It sends no transaction. Reading and on-chain actions never need it.

1. `POST /api/auth/nonce` stores 128 random bits for five minutes, bound to one address.
2. The browser writes the message with the times of the server, and the wallet signs it.
3. `POST /api/auth/verify` checks domain, address of the page, chain, times and wording. The message is written again from its parts and has to be the same text, so nothing can hide in it. Domain and address are compared with the `Origin` of the request, which already has to be one of ours.
4. The nonce is checked and used up in one statement, before the signature is looked at. Every nonce gets one attempt.
5. The signature is checked here for wallets that are a key, and on the chain for wallets that are contracts (EIP-1271, ERC-6492). When the chain does not answer, that is 503, not a wrong signature.

The session is a random token of 256 bits in the cookie `__Host-cluzn` (HttpOnly, Secure, SameSite=Lax, seven days). The database has only its SHA-256. Over http on this computer the cookie is called `cluzn-local`, because browsers refuse the other one there. Signing in again ends the session before it.

The session of an account ends as soon as the wallet changes to another account or disconnects, in every open tab. If the server cannot be reached then, the browser remembers it and ends the session on the next page. The browser keeps no secret in its storage: only that there was a connection, whose session it is, and which transactions still wait.

## Transactions

Everything goes through `src/wallet/tx.js`. It checks account and network, simulates the call, and only then asks the wallet. The address of every contract comes from `src/config/addresses.js` and from nowhere else, also where a page only shows it. A transaction that the assistant or the API prepared is built once more in the browser, from the wish and the chain. The addresses, data and amounts in the answer are not used. Token permissions are for the exact amount and never endless. What was sent is written down, so the same transaction is not sent again after a double click or a reload.

A page knows the time of the newest block. When that is more than five minutes old, or the network goes back in time, the page says that the numbers are old and since when. It never puts older numbers over newer ones.

## The API

Every route is added through `server/guard.js`, in this order:

1. **Origin.** A request that changes something must carry the `Origin` of our own site. This comes on top of SameSite cookies.
2. **Rate limit.** Counted in Postgres with one atomic statement, so all server instances share one count. Above the limit the answer is 429 with `Retry-After`.
3. **Input.** Path, query and body are checked with zod. Unknown fields are refused. A body may have 64 KB and ten seconds to arrive.
4. **Session.** Only on routes that need one. No session is 401 with `not_signed_in`. Afterwards the limit is also counted per user.

| Limit | Window | Per connection | Per user |
| --- | --- | --- | --- |
| Public reads | 1 minute | 120 | 240 |
| Sign-in | 10 minutes | 30 | 30 |
| AI | 1 minute | 6 | 10 |
| Questions | 1 day | 5 | 50 |
| Writes | 1 minute | 30 | 30 |
| Functions from outside, REST and MCP together | 1 hour | 60 | 1,000 for each API key |

`/api/health` has no limit: it does no work and must answer without a database. When the counter cannot be reached, each server counts public reads and functions in its own memory. Sign-in, AI and writes do not answer then.

IP addresses are never stored. The counter holds an HMAC of the address, made with `SESSION_SECRET`. An IPv6 connection counts as one visitor with its whole /64 network.

Errors carry a short code, one sentence and a request id. SQL, file names and settings stay in the server log, and connection strings are removed there too.

## Programs of other people

- `/api/v1` and `/api/mcp` are open to everybody. They only read, and build transactions that nobody has signed. There is no key, seed or wallet on the server that they could use.
- CORS is open on `/api/v1` only, and those routes ignore cookies. So a foreign page learns nothing that a stranger could not ask for as well.
- `/api/mcp` refuses a foreign `Origin` with 403, against DNS rebinding.
- An API key is 256 random bits. The database has its SHA-256 hash and the first ten characters. It is shown once, never logged, and works until it is revoked. Creating and revoking are in the audit log.
- A key raises the hourly limit. It cannot sign in, change a setting or move money.
- `mcp/stdio.js` needs no secret. It writes to stderr only and never prints the key.
- `examples/agent.js` is the only code in this repository that signs. It refuses every RPC that is not on the same computer.

## What owners write about their agents

The name and the metadata address of an agent are written by strangers. Names are only ever shown as text, and in the share image they become pixels.

`GET /api/public/agents/:id/profile` lets the server read the metadata file. The address could be meant for our own network, so `server/profile.js`:

- opens only `https` on port 443 without a password, and `ipfs` through one gateway, `ipfs.filebase.io`
- looks the name up itself, refuses it when any of its addresses is not public, and connects to exactly the address it checked. A name that changes its answer in between gains nothing.
- follows at most three redirects and checks each one in the same way
- stops after 3 seconds or 100 KB
- keeps only a description and a web address, without hidden characters. Pictures are not shown.

## Machines

- An image can only come from a public registry. Addresses in numbers, `localhost` and names that only exist inside a network are refused, because the provider would fetch them from its own network.
- Image and key go to the provider as values. No command is put together from them, and only the type and the body of a key are kept.
- A machine costs us money before it starts on the chain. So one wallet may prepare two at a time, and after three that never started it gets no more for a day. After twenty in a day for everybody, nothing is rented by itself until the operator looks. This only matters with an automatic provider.
- Settings of a machine are only as private as they need to be: an image name and a public key. Private keys are refused in the browser and on the server.
- Where a machine can be reached is encrypted with `FIELD_KEY` (AES-256-GCM, bound to its job) and removed when the job ends. Only the buyer gets it, after the server asked the chain who that is.
- The worker runs on a computer of the operator. It stops a machine first and settles afterwards, never for more minutes than were held or passed. A watchdog asks only the provider and the chain, so it also stops machines while the database is down.
- `worker/compute/signer.js` signs on a test network only. On mainnet it is always off, whatever `.env` says: start and settle wait on `/operator` for the connected wallet, which needs `OPERATOR_ROLE`.

## Ask Cluzn

- Ollama listens on the computer of the operator only. The gateway in front of it takes requests that the API signed with `AI_GATEWAY_SECRET`, each one once and for 60 seconds.
- The model has no key, no wallet and no address of a server. It can only ask for the seven functions in `server/tools`, and none of them signs or sends.
- Names of agents are quoted data for the model. A transaction is only prepared from values that the visitor wrote. After a name was read, the visitor must also have asked for this very action. An agent that was found by its name only counts when no other fits, because anybody can take nearly the same name.
- An answer is shown as text. Our own parser knows bold, code, lists and links to our own pages. HTML, pictures and foreign links stay plain text.
- Conversations are saved for signed-in users only. Every statement asks for the user as well, and deleting one deletes its messages.

## The console

`/operator` is a normal page without anything secret in it. Its data comes from routes that check the session against `ADMIN_WALLETS` each time. Every action on the chain is signed by the connected wallet, and the contracts check its role once more. Pausing everything asks for a typed word, and cannot be undone by the same wallet.

## The database

- The API and the worker sign in as `cluzn_app`. It can read and write rows, but cannot create, change or drop a table. It can only add to `audit_log`. In `chain_events` it can also delete, because the indexer takes back what it copied from a block that the chain replaced, but it cannot change a row.
- Only `npm run db:migrate` uses the owner. That address stays on the computer that migrates and never goes to Vercel.
- Values always travel as parameters. `server/db.js` has no way to paste text into a statement.
- Secrets such as session tokens and API keys are stored as hashes only.

## Packages and builds

- `package.json` lifts packages with known problems to repaired versions where that is possible (`overrides`). What is left is in the list below.
- `npm run check:secrets` looks through all files. With `-- --history` or `-- --dist` it is for the history and the finished site. It knows the forms of our secrets and the values in `.env`, and only says where something is. `.githooks/pre-commit` runs it before every commit; `npm install` switches that on.
- The finished site has no source maps, and no script in it knows the name of a setting that does not start with `VITE_`.
- `.github/workflows/check.yml` may only read the repository. Its database tests need the secret `TEST_DATABASE_URL_OWNER`: the owner of a Neon branch for tests, with the role `cluzn_app` in it. Never use the branch with real data.

## Findings in the contracts

The contracts are finished and were not changed. `test/contracts/extra/findings.test.js` has a test for each of these that shows how it is today, and one that says how it should be and fails. What to do is a decision of the operator.

1. **A score can be bought (medium).** Anybody can be the sponsor of their own agent. Twenty lines of 1 USDG, drawn together and repaid a day later, cost 0.40 USDG in fees and give 720 of 1,000 points. Three of them open the way to a seat. Dollars that go back in the same minute count as well. No lender loses anything through this, because every line is backed. But the score says less than it seems to, and a seat is then only protected by the value of the locked CLZN. Without changing a contract: keep free coverage of Seats at 0, or keep `seatSize` worth several times the line of a seat. A higher `minRepaid` alone only costs a few cents more.
2. **A token that blocks people can hold up the end of a default (low).** `CluznCollateral.settle` sends the rest back to the depositor in the same transaction. When the token refuses that, the part of the treasury stays inside too. Lenders were paid before that. No token is accepted yet. Do not accept one that can block addresses.
3. **One sponsor can use up the weekly limit of invites (low).** It costs nothing but the bond, which comes back. Only new lines are held up. The admin can raise the limit.

## What is still open

- No audit by somebody else. Slither was not available and did not run.
- The timelock is not the admin yet. Until then one wallet can change limits and roles at once.
- An RPC that invents a whole answer with a fresh time cannot be noticed by the page. A wallet asks its own RPC, simulates again there, and the contracts have the last word.
- Whoever controls the site itself controls what it shows. The wallet window is the last place to see the real transaction.
- A site that looks like ours can ask for a signature and pass on our nonce in that moment. The message names our domain, and wallets warn when it is not the one that asks. Nothing on our side can stop it. Such a session cannot move money.
- Many addresses get many limits. The queue of the model stays short and answers "busy", so others wait, but nothing falls over. Vercel has to stop floods before they reach us.
- `zod` 3 inside of Reown AppKit has a known problem with very large input (`npm audit`: high). It only runs in the browser of the visitor, on answers of Reown. AppKit pins it, and version 4 does not fit there.
- `elliptic`, `glob` and `minimatch` in Hardhat have known problems. They are only used for tests on this computer.
- A connection with a real phone wallet has not been tried.

## Audit log

`server/audit.js` writes down sign-in, sign-out, key creation and removal, spec uploads, starter requests and every operator action. It refuses details whose name looks like a secret.
