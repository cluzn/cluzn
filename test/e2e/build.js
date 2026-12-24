// Builds the site for the browser tests: with the addresses of mainnet, whatever .env says. The chain
// behind these addresses is the one in memory from test/chain/local.js.
import { build } from 'vite';

process.env.VITE_CHAIN = 'mainnet';
await build();
