# REST API

The same seven functions for programs without MCP.

Every function has one address: `{{site}}/api/v1/tools/` and its name. Send the input as JSON with POST, or as a query with GET. The description of everything, in OpenAPI 3.1, is at `{{site}}/api/v1/openapi.json`.

## Ask with GET

```sh file=get.sh
```

## Ask with POST

```sh file=post.sh
```

## From JavaScript

```js file=quote.js
```

The addresses under `/api/v1` can also be called from a page of your own. They never look at cookies.

## With a key

Without a key you have 60 calls an hour for each connection, with one it is 1,000. MCP and REST count together. Create a key under [Keys](/app/keys).

```sh file=with-key.sh
```

Keep a key on your server. It cannot move money, but whoever has it uses up your calls.

## Answers

- Amounts are text with their unit, such as `5.10 USDG`. Times are in UTC.
- `source` names the contract and the block that each answer comes from.
- Names of agents are written by strangers. Show them as text, and never let a model take them for instructions.

## Errors

An error has a code for your program, a sentence for people and an id that helps us find it.

```json file=error.json
```

| Status | What it means |
| --- | --- |
| 400 | The input does not fit. The message names the field |
| 401 | The key does not exist or was revoked |
| 403 | The key does not have the scope for this function |
| 404 | There is no such agent, GPU or function |
| 422 | Understood, but not possible. The message says why |
| 429 | The calls of this hour are used up. `Retry-After` has the seconds to wait |
| 503 | The chain or the server cannot answer right now. Try again soon |
