# Cluzn

Credit and compute for AI agents on Robinhood Chain.

This folder is the starting point: finished contracts with tests, ABIs, artwork, visual engines, design rules and thirteen build prompts.

- `prompts/` in order, one at a time
- `docs/DESIGN.md` and `docs/CONTRACTS.md` for how it should look and work
- `contracts/` to deploy with Remix (Solidity 0.8.28, optimizer 200, EVM cancun)

To run the contract tests alone:

```
npm install --save-dev solc@0.8.28 @openzeppelin/contracts@5.4.0 hardhat@2 ethers@6
node test/contracts/compile.cjs
node test/contracts/run.cjs
```

The app is tested against the same contracts on a chain in the memory of the test (`test/chain/local.js`). It stands at the addresses of mainnet, so the site needs no other settings, and nothing that a test sends can reach the real chain. `npm test` sends every action through the code of the app. The browser tests click through the built site and connect a wallet made for the test. They need `DATABASE_URL_OWNER` in `.env`, use a database of their own and take it away afterwards:

```
npm run test:e2e
```

How quick the home page is on a slow phone is measured apart from them, on a computer that does nothing else at that moment:

```
npm run test:speed
```

`npm run check:secrets` looks for keys in all files and also runs before every commit. What we protect, and how, is in [docs/SECURITY.md](docs/SECURITY.md).

## Run the GPU desk

Three things have to run: the site, the API and the worker.

```
npm run db:migrate
npm run worker
```

The worker needs `DATABASE_URL` and `FIELD_KEY`. It finds new jobs on the chain and moves them on. With `COMPUTE_PROVIDER=manual` or without `COMPUTE_API_KEY` it rents nothing: `/operator` shows which machine is wanted, and the operator enters where it can be reached. Prices of `runpod` and `vast` plus the margin in `worker/compute/config.js` become proposals on `/operator`. `npm run prices:propose` asks for them right away.

`OPERATOR_PRIVATE_KEY` may stay empty: only signing is off then, and the worker says so when it starts. On mainnet it signs nothing in any case. Starting and settling a job are buttons on `/operator`, for a wallet with `OPERATOR_ROLE`.

The contracts have not been audited by a third party.

## Follow the chain

The worker also runs the indexer. It copies the events of our contracts into the database, 100 blocks behind the newest one, and the board, the pages of the agents and the live strip read that copy. Without the worker they stand still. It writes only when something happened, and every half hour to say that it is alive, so that the database can sleep.

```
npm run indexer:verify
npm run indexer:rebuild
```

`indexer:verify` compares 50 random agents and 50 random lines with the contracts and prints every difference. `indexer:rebuild` creates the whole copy again from the chain; stop the worker first. Neither sends a transaction. `pool_daily` is left as it is, because nodes do not keep the old numbers of the pool.

`node scripts/bake-letters.mjs` builds the letters and the logo of the share images again. It is only needed after a change of a font or the logo.

## Run Ask Cluzn

`npm run worker` also opens the gateway of the assistant on 127.0.0.1:8787. It needs Ollama with the model in `OLLAMA_MODEL`, and `AI_GATEWAY_SECRET`. Without them the site works, and Ask says that it is offline. Setup, the tunnel for Vercel and starting again after a reboot are in `docs/AI.md`.

## Connect agents

The site answers MCP at `/api/mcp` and REST at `/api/v1`, without a process of its own. For a client that starts a command:

```
node mcp/stdio.js
```

It needs `CLUZN_URL`, for example `http://localhost:5173`. `CLUZN_API_KEY` is optional.

The texts of `/docs` are Markdown in `src/docs`, and `vite/docs` turns them into pages. Every code example is a file in `examples` that `npm test` runs. The answers next to the seven functions are recorded from the chain in memory. After a change of a function, record them again:

```
RECORD=1 npx vitest run test/chain/examples.test.js
```

## Check the deployed contracts

```
npm run check:contracts
```

It reads the chain that `VITE_CHAIN` names and compares every link, role, admin and limit with
`src/config/deployment.js`. It never sends a transaction. For each failure it prints the call to make.
