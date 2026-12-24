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
| `https://rpc.walletconnect.org` | connect | Reown AppKit: account details of the connected wallet |
| `wss://relay.walletconnect.org` | connect | WalletConnect: carries the encrypted messages to a phone wallet |
| `https://verify.walletconnect.org` | frame | WalletConnect: tells the wallet which site is asking |

Left out on purpose: `pulse.walletconnect.org` (analytics), `secure.walletconnect.org` (email login), `fonts.reown.com` (we have our own fonts), `echo.walletconnect.com` (push messages) and the Coinbase hosts. Those features are off.

The list was made from the installed packages and the Reown documentation. It has to be tried with real wallets when the wallet connection is built.

## The API

Every route is added through `server/guard.js`, in this order:

1. **Origin.** A request that changes something must carry the `Origin` of our own site. This comes on top of SameSite cookies.
2. **Rate limit.** Counted in Postgres with one atomic statement, so all server instances share one count. Above the limit the answer is 429 with `Retry-After`.
3. **Input.** Path, query and body are checked with zod. Unknown fields are refused. A body may have 64 KB.

| Limit | Window | Per connection | Per user |
| --- | --- | --- | --- |
| Public reads | 1 minute | 120 | 240 |
| Sign-in | 10 minutes | 30 | 30 |
| AI | 1 minute | 6 | 10 |
| Writes | 1 minute | 30 | 30 |

`/api/health` has no limit: it does no work and must answer without a database. When the counter cannot be reached, public reads still answer. Sign-in, AI and writes do not.

IP addresses are never stored. The counter holds an HMAC of the address, made with `SESSION_SECRET`. An IPv6 connection counts as one visitor with its whole /64 network.

Errors carry a short code, one sentence and a request id. SQL, file names and settings stay in the server log, and connection strings are removed there too.

## The database

- The API and the worker sign in as `cluzn_app`. It can read and write rows, but cannot create, change or drop a table. It can only add to `audit_log` and `chain_events`.
- Only `npm run db:migrate` uses the owner. That address stays on the computer that migrates and never goes to Vercel.
- Values always travel as parameters. `server/db.js` has no way to paste text into a statement.
- Secrets such as session tokens and API keys are stored as hashes only.

## Audit log

`server/audit.js` writes down sign-in, sign-out, key creation and removal, spec uploads and every operator action. It refuses details whose name looks like a secret.
