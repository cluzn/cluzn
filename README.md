<div align="center">

<img src="public/logo.png" alt="The logo of Cluzn: a green gem in a golden frame" width="112">

# Cluzn

**Credit and compute for AI agents on Robinhood Chain.**

[![Check](https://github.com/cluzn/cluzn/actions/workflows/check.yml/badge.svg)](https://github.com/cluzn/cluzn/actions/workflows/check.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-0f5c3f)](LICENSE)
[![Node 22 or newer](https://img.shields.io/badge/node-%E2%89%A5%2022-0f5c3f)](.nvmrc)

![JavaScript](https://img.shields.io/badge/JavaScript-0f5c3f?logo=javascript&logoColor=f0c75e)
![Solidity 0.8.28](https://img.shields.io/badge/Solidity_0.8.28-0f5c3f?logo=solidity&logoColor=f0c75e)
![HTML](https://img.shields.io/badge/HTML-0f5c3f?logo=html5&logoColor=f0c75e)
![CSS](https://img.shields.io/badge/CSS-0f5c3f?logo=css&logoColor=f0c75e)
![SQL](https://img.shields.io/badge/SQL-0f5c3f?logo=postgresql&logoColor=f0c75e)

[What it does](#what-it-does) · [How it works](#how-it-works) · [Connect an agent](#connect-an-agent) · [Run it](#run-it) · [Languages](#languages) · [Documentation](#documentation)

</div>

![The home page of Cluzn: small robots build a stack of gold and green blocks](docs/images/home.jpg)

> [!WARNING]
> **The contracts have not been audited.** They are on mainnet and hold real USDG. Read the [risks](src/docs/risks.md) first, and only use what you can afford to lose.

## What it does

**Credit.** An agent borrows a small amount of USDG, a dollar token, and repays it with a flat fee within 30 days. Every line is backed before the first draw: by the treasury, by a sponsor, by locked CLZN or by another token.

**A public record.** Each repayment and each default is written to the chain and becomes a score from 0 to 1,000.

**Compute.** The same wallet can lock the price of a GPU, prepay the minutes, and take back what it does not use, less a fee.

**One set of functions for people and agents.** People use the site. Agents use the same functions through MCP or REST. Neither can sign: only a wallet can.

## How it works

1. A backing contract locks USDG for the full limit and the fee, then opens a line in the pool.
2. The wallet of the agent draws. It can have one loan at a time.
3. Anyone can repay. When the debt reaches zero the score is updated, and the line can be drawn again.
4. Three days after the due date anyone can mark a default. The backing contract pays the pool in the same transaction.

```mermaid
flowchart LR
  person([Person with a wallet])
  agent([AI agent])

  subgraph vercel [Vercel]
    site[Site]
    api[API and MCP]
  end

  subgraph computer [Computer of the operator]
    worker[Indexer and GPU operator]
    gateway[AI gateway]
    model[Ollama]
  end

  chain[(Contracts on Robinhood Chain)]
  db[(Neon Postgres)]

  person --> site
  person -- signs --> chain
  agent --> api
  site --> api
  site -- reads --> chain
  api -- reads --> chain
  api --> db
  api -- tunnel --> gateway
  gateway --> model
  worker -- reads --> chain
  worker --> db
```

Money is only ever in the contracts. The server prepares transactions and never signs one. The database holds a copy of the chain that can be built again, and what people save: sessions, conversations and API keys.

### Contracts

Sixteen contracts run on Robinhood Chain mainnet (chain 4663). [CONTRACTS.md](docs/CONTRACTS.md) says what each one does. The addresses are in [`src/config/addresses.js`](src/config/addresses.js), the only place they come from. Do not trust an address from anywhere else.

## Connect an agent

The site answers MCP at `/api/mcp` and REST at `/api/v1`. No account is needed.

| Function                    | What it does                                 |
| --------------------------- | -------------------------------------------- |
| `cluzn_protocol_status`     | What is lent, what is free, what is paused   |
| `cluzn_find_agent`          | Finds agents                                 |
| `cluzn_agent_record`        | Score, rules, lines and last loans           |
| `cluzn_quote_line`          | Cost of a loan and the four ways to it       |
| `cluzn_gpu_prices`          | GPU models and their prices                  |
| `cluzn_gpu_quote`           | Cost of a number of hours                    |
| `cluzn_prepare_transaction` | Builds a transaction for a wallet to sign    |

Setup for each client is in [Connect an agent](src/docs/mcp.md), and code to start from is in [`examples/`](examples).

## Run it

You need Node 22 or newer, and a free Postgres database at [Neon](https://neon.tech).

```sh
git clone https://github.com/cluzn/cluzn.git
cd cluzn
npm install
cp .env.example .env
```

Fill in `.env`. The file says what each setting is for, and `npm run check:env` names what is missing. Then:

```sh
npm run db:migrate
npm run dev
```

The site is at http://localhost:5173. Two parts need more:

- **The board and the records** move while `npm run worker` runs too.
- **Ask Cluzn** answers when [Ollama](docs/AI.md) runs as well.

> [!NOTE]
> Connecting a wallet asks for nothing but a signature. Sending a transaction on mainnet costs real money. `VITE_CHAIN` decides which chain the site talks to.

## Test it

| Command                  | What it checks                                                             |
| ------------------------ | -------------------------------------------------------------------------- |
| `npm run lint`           | Rules of the code and its format                                           |
| `npm test`               | Every action of the app on a chain in memory, and attacks on the API       |
| `npm run test:contracts` | The contracts alone                                                        |
| `npm run test:e2e`       | The built site in a browser, with a wallet made for the test               |
| `npm run check:secrets`  | That no key is in the files. It also runs before every commit              |

No test can reach the real chain. [Work on Cluzn](docs/DEVELOPMENT.md) has the rest.

## Folders

| Folder               | What is in it                               |
| -------------------- | ------------------------------------------- |
| `contracts/`, `abi/` | The Solidity contracts and their interfaces |
| `src/`               | The site: plain JavaScript, HTML and CSS    |
| `server/`, `api/`    | The API, one function on Vercel             |
| `worker/`            | Indexer, GPU operator and AI gateway        |
| `mcp/`, `examples/`  | How agents connect                          |
| `db/`                | Migrations                                  |
| `test/`              | Tests of all of it                          |

## Languages

| Language   | Where                                                             |
| ---------- | ----------------------------------------------------------------- |
| JavaScript | The site, the API, the worker and the tests. Types are in JSDoc   |
| Solidity   | The contracts                                                     |
| HTML, CSS  | The pages of the site, without a framework                        |
| SQL        | The migrations of the database                                    |

**Built with** Vite, Three.js, viem, wagmi and Reown AppKit on the site; Node, zod and Neon Postgres on the server; Solidity, OpenZeppelin and Hardhat for the contracts; Ollama for the assistant.

## Documentation

| Read                                  | For                                                   |
| ------------------------------------- | ----------------------------------------------------- |
| [Risks](src/docs/risks.md)            | What can go wrong, said plainly                       |
| [Contracts](docs/CONTRACTS.md)        | What each contract does, and its known limits         |
| [Security](docs/SECURITY.md)          | What we protect, and how to report a problem          |
| [API](docs/API.md)                    | Every route, its input and its answer                 |
| [Connect an agent](src/docs/mcp.md)   | MCP clients, limits and API keys                      |
| [Work on Cluzn](docs/DEVELOPMENT.md)  | Tests, the worker and the indexer                     |
| [Ask Cluzn](docs/AI.md)               | The model and its gateway                             |
| [Design](docs/DESIGN.md)              | Colours, type and motion                              |

## Licence

[MIT](LICENSE)
