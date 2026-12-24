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

The contracts have not been audited by a third party.

## Check the deployed contracts

```
npm run check:contracts
```

It reads the chain that `VITE_CHAIN` names and compares every link, role, admin and limit with
`src/config/deployment.js`. It never sends a transaction. For each failure it prints the call to make.
