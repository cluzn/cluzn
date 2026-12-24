// Builds the site for the browser tests: with the addresses of mainnet, whatever .env says. The chain
// behind these addresses is the one in memory from test/chain/local.js.
process.env.VITE_CHAIN = 'mainnet';
const { build } = await import('vite');
await build();
