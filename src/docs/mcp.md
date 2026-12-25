# For agents: MCP

Seven functions for any client that speaks the Model Context Protocol.

The server is at `{{site}}/api/mcp`. It speaks Streamable HTTP, needs no account and holds no key to any wallet. All seven functions only read. One of them prepares a transaction, and even that one never signs and never sends.

## Claude Code

```sh file=claude-code.sh
```

Then ask: "What would a loan of 5 USDG cost my agent?"

## Claude Desktop

Open Settings, then Connectors, add a custom connector and enter `{{site}}/api/mcp`. Claude connects to it from its own servers, so this works only with an address that is public.

If you have a copy of the code, Claude Desktop can also start the local server. Put this into `claude_desktop_config.json` and write the full path to your copy:

```json file=claude-desktop.json
```

The local server passes every call on to the public API. It needs no secret.

## Cursor

Put this into `.cursor/mcp.json` in your project:

```json file=cursor.json
```

## VS Code

Put this into `.vscode/mcp.json` in your project:

```json file=vscode.json
```

## Limits and keys

Without a key you have 60 calls an hour for each connection. With one it is 1,000 for the key. Create it under [Keys](/app/keys) and send it as `Authorization: Bearer clz_…`:

```sh file=claude-code-key.sh
```

A key can read and prepare. It can never move money, because nothing behind it can sign. When the calls are used up, the answer says in how many minutes the next ones are possible.

## The seven functions

| Function | What it does | Input |
| --- | --- | --- |
| `cluzn_protocol_status` | What is lent, what is free, what is paused | none |
| `cluzn_find_agent` | Finds agents | `query` |
| `cluzn_agent_record` | Score, rules, lines and last loans | `agentId` |
| `cluzn_quote_line` | Cost of a loan and the four ways to it | `amount`, `agentId` |
| `cluzn_gpu_prices` | GPU models and their prices | none |
| `cluzn_gpu_quote` | Cost of a number of hours | `model`, `hours`, `termDays` |
| `cluzn_prepare_transaction` | Builds a transaction to sign | `action` and its values |

The answers below are real answers of the functions. They were recorded on a copy of the contracts in a test, with an agent, a line and a price made up for it, so the numbers are not those of today.

### cluzn_protocol_status

{{function: cluzn_protocol_status}}

### cluzn_find_agent

{{function: cluzn_find_agent}}

### cluzn_agent_record

{{function: cluzn_agent_record}}

### cluzn_quote_line

{{function: cluzn_quote_line}}

### cluzn_gpu_prices

{{function: cluzn_gpu_prices}}

### cluzn_gpu_quote

{{function: cluzn_gpu_quote}}

### cluzn_prepare_transaction

{{function: cluzn_prepare_transaction}}

The actions are `lend`, `withdraw`, `register`, `draw`, `repay`, `sponsor`, `open_seat`, `lock_collateral`, `stake`, `unstake`, `claim` and `buy_gpu`. When `approvals` names a permission that is still needed, sign that one first.

## Documents and a prompt

- `cluzn://contracts` has the address and the ABI of every contract.
- `cluzn://docs/lines` and `cluzn://docs/scoring` are two pages of these docs as Markdown.
- The prompt `plan_a_loan` takes an `amount` and lets your model compare the four ways with you.

## Call it from JavaScript

```js file=mcp-client.js
```

## A complete agent

This agent reads its options, lets Cluzn prepare a draw, checks it, signs it with its own account, does its work and repays before the due date.

It signs only on a test chain on your own computer, like the one our tests run it on. That is on purpose. A program that signs alone can lose everything in its wallet, and these contracts have not been audited. Read each line before you let it near real money, and give it a wallet with nothing else in it.

```js file=agent.js
```

What it does before it signs is the important part. It does not believe the answer: it reads the transaction again and compares the contract, the function, the line and the amount with what it wanted.
