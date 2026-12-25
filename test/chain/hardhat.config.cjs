// The network of test/chain/local.js. It lives in the memory of the test and has no address of its own.
// It starts in the past, because skipping to the first block of the deployment takes one second each.
const { FIRST_BLOCK } = require('./first-block.cjs');

module.exports = {
  solidity: '0.8.28',
  networks: {
    hardhat: {
      chainId: 4663,
      hardfork: 'cancun',
      initialDate: new Date(Date.now() - (FIRST_BLOCK + 60) * 1000).toISOString(),
      // Whoever sends is impersonated. Only the example agent signs, with a key that never had anything.
      accounts: { count: 1 },
    },
  },
};
