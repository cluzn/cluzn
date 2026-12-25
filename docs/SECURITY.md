# Security

What protects the API and the pages today. The full threat list follows before launch.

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

Everything goes through `src/wallet/tx.js`. It checks account and network, simulates the call, and only then asks the wallet. Token permissions are for the exact amount and never endless. What was sent is written down, so the same transaction is not sent again after a double click or a reload.

## The API

Every route is added through `server/guard.js`, in this order:

1. **Origin.** A request that changes something must carry the `Origin` of our own site. This comes on top of SameSite cookies.
2. **Rate limit.** Counted in Postgres with one atomic statement, so all server instances share one count. Above the limit the answer is 429 with `Retry-After`.
3. **Input.** Path, query and body are checked with zod. Unknown fields are refused. A body may have 64 KB.

4. **Session.** Only on routes that need one. No session is 401 with `not_signed_in`. Afterwards the limit is also counted per user.

| Limit | Window | Per connection | Per user |
| --- | --- | --- | --- |
| Public reads | 1 minute | 120 | 240 |
| Sign-in | 10 minutes | 30 | 30 |
| AI | 1 minute | 6 | 10 |
| Questions | 1 day | 5 | 50 |
| Writes | 1 minute | 30 | 30 |
| Functions from outside, REST and MCP together | 1 hour | 60 | 1,000 for each API key |

`/api/health` has no limit: it does no work and must answer without a database. When the counter cannot be reached, public reads still answer. Sign-in, AI and writes do not.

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

- Settings of a machine are only as private as they need to be: an image name and a public key. Private keys are refused in the browser and on the server.
- Where a machine can be reached is encrypted with `FIELD_KEY` (AES-256-GCM, bound to its job) and removed when the job ends. Only the buyer gets it, after the server asked the chain who that is.
- The worker runs on a computer of the operator. It stops a machine first and settles afterwards, never for more minutes than were held or passed. A watchdog asks only the provider and the chain, so it also stops machines while the database is down.
- `worker/compute/signer.js` signs on a test network only. On mainnet it is always off, whatever `.env` says: start and settle wait on `/operator` for the connected wallet, which needs `OPERATOR_ROLE`.

## Ask Cluzn

- Ollama listens on the computer of the operator only. The gateway in front of it takes requests that the API signed with `AI_GATEWAY_SECRET`, each one once and for 60 seconds.
- The model has no key, no wallet and no address of a server. It can only ask for the seven functions in `server/tools`, and none of them signs or sends.
- Names of agents are quoted data for the model. A transaction is only prepared from values that the visitor wrote.
- An answer is shown as text. Our own parser knows bold, code, lists and links to our own pages. HTML, pictures and foreign links stay plain text.
- Conversations are saved for signed-in users only. Every statement asks for the user as well, and deleting one deletes its messages.

## The console

`/operator` is a normal page without anything secret in it. Its data comes from routes that check the session against `ADMIN_WALLETS` each time. Every action on the chain is signed by the connected wallet, and the contracts check its role once more. Pausing everything asks for a typed word, and cannot be undone by the same wallet.

## The database

- The API and the worker sign in as `cluzn_app`. It can read and write rows, but cannot create, change or drop a table. It can only add to `audit_log`. In `chain_events` it can also delete, because the indexer takes back what it copied from a block that the chain replaced, but it cannot change a row.
- Only `npm run db:migrate` uses the owner. That address stays on the computer that migrates and never goes to Vercel.
- Values always travel as parameters. `server/db.js` has no way to paste text into a statement.
- Secrets such as session tokens and API keys are stored as hashes only.

## Audit log

`server/audit.js` writes down sign-in, sign-out, key creation and removal, spec uploads, starter requests and every operator action. It refuses details whose name looks like a secret.
