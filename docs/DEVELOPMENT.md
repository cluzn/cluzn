# Work on Cluzn

How to test it, and how to look after the parts that run. What it is and how to start it is in the [README](../README.md).

## Tests

| Command | What it does |
| --- | --- |
| `npm run lint` | Rules of the code and its format |
| `npm test` | Every action of the app against our contracts on a chain in memory, and attacks on the API. With `DATABASE_URL_OWNER` also the database |
| `npm run test:e2e` | Clicks through the built site with a wallet made for the test |
| `npm run test:contracts` | The contracts alone |
| `npm run test:speed` | How quick the home page is on a slow phone. Only on a computer that does nothing else at that moment |
| `npm run check:env` | Which settings are missing, without their values |
| `npm run check:contracts` | The deployed contracts against `src/config/deployment.js` |
| `npm run check:secrets` | Looks for keys in all files. It also runs before every commit |

The chain in memory (`test/chain/local.js`) stands at the addresses of mainnet, so the site needs no other settings, and nothing that a test sends can reach the real chain. The tests with a database need `DATABASE_URL_OWNER` in `.env`, use a database of their own and take it away afterwards.

`check:contracts` reads the chain that `VITE_CHAIN` names and compares every link, role, admin and limit. It never sends a transaction. For each failure it prints the call to make.

The contracts were deployed with Remix: Solidity 0.8.28, optimizer 200, EVM cancun.

## Run the GPU desk

Three things have to run: the site, the API and the worker.

```
npm run db:migrate
npm run worker
```

The worker needs `DATABASE_URL` and `FIELD_KEY`. It finds new jobs on the chain and moves them on. With `COMPUTE_PROVIDER=manual` or without `COMPUTE_API_KEY` it rents nothing: `/operator` shows which machine is wanted, and the operator enters where it can be reached. Prices of `runpod` and `vast` plus the margin in `worker/compute/config.js` become proposals on `/operator`. `npm run prices:propose` asks for them right away.

`OPERATOR_PRIVATE_KEY` may stay empty: only signing is off then, and the worker says so when it starts. On mainnet it signs nothing in any case. Starting and settling a job are buttons on `/operator`, for a wallet with `OPERATOR_ROLE`.

## Follow the chain

The worker also runs the indexer. It copies the events of our contracts into the database, 100 blocks behind the newest one, and the board, the pages of the agents and the live strip read that copy. Without the worker they stand still. It writes only when something happened, and every half hour to say that it is alive, so that the database can sleep.

```
npm run indexer:verify
npm run indexer:rebuild
```

`indexer:verify` compares 50 random agents and 50 random lines with the contracts and prints every difference. `indexer:rebuild` creates the whole copy again from the chain; stop the worker first. Neither sends a transaction. `pool_daily` is left as it is, because nodes do not keep the old numbers of the pool.

`node scripts/bake-letters.mjs` builds the letters and the logo of the share images again. It is only needed after a change of a font or the logo.

## Run Ask Cluzn

`npm run worker` also opens the gateway of the assistant on 127.0.0.1:8787. It needs Ollama with the model in `OLLAMA_MODEL`, and `AI_GATEWAY_SECRET`. Without them the site works, and Ask says that it is offline. Setup, the tunnel for Vercel and starting again after a reboot are in [AI.md](AI.md).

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
