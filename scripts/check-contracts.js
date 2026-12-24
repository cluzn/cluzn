// Reads the deployed contracts and says what is right, wrong or still to do. It sends nothing.
import { existsSync } from 'node:fs';
import { createPublicClient, http } from 'viem';
import { listAddresses } from '../src/config/addresses.js';
import { selectChain } from '../src/config/chain.js';
import { findDeployment } from '../src/config/deployment.js';
import { checkContracts } from './contracts/checks.js';

const WORDS = { pass: 'PASS ', fail: 'FAIL ', todo: 'TO DO', info: 'INFO ' };

if (existsSync('.env')) process.loadEnvFile('.env');
const chain = selectChain(process.env.VITE_CHAIN);
const expected = findDeployment(chain.id);
const addresses = Object.fromEntries(
  listAddresses(chain.id).map(({ name, address }) => [name, address]),
);

if (!expected || Object.keys(addresses).length === 0) {
  console.error(`Nothing is deployed on ${chain.name} (${chain.id}).`);
  process.exit(1);
}

// An empty line in .env counts as missing.
const url = process.env.RPC_URL || process.env.RPC_URL_FALLBACK || undefined;
const client = createPublicClient({
  chain,
  transport: http(url, { timeout: 15_000, retryCount: 3 }),
  batch: { multicall: { wait: 20 } },
});

try {
  const id = await client.getChainId();
  if (id !== chain.id) throw new Error(`The RPC serves chain ${id}, not ${chain.id}`);
  const { block, findings } = await checkContracts(client, { addresses, expected });
  console.log(`${chain.name} (${chain.id}), block ${block}`);

  for (const group of new Set(findings.map((finding) => finding.group))) {
    console.log(`\n${group}`);
    for (const { state, text, fix } of findings.filter((finding) => finding.group === group)) {
      console.log(`  ${WORDS[state]}  ${text}`);
      if (fix) console.log(`         ${state === 'todo' ? 'Later' : 'Do this in Remix'}: ${fix}`);
    }
  }

  const count = (/** @type {string} */ state) =>
    findings.filter((finding) => finding.state === state).length;
  console.log(`\n${count('pass')} passed, ${count('fail')} failed, ${count('todo')} to do`);
  if (count('fail') > 0) process.exitCode = 1;
} catch (error) {
  // viem writes the address of the RPC into its messages, and that can contain a key.
  const { name, shortMessage } = /** @type {import('viem').BaseError} */ (error);
  console.error(
    `The check stopped: ${shortMessage ?? (error instanceof Error && !shortMessage ? error.message : name)}`,
  );
  process.exitCode = 1;
}
