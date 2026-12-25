// An agent that borrows 5 USDG, works, and pays it back before the due date. Cluzn prepares each
// transaction. The agent checks it and signs it with its own account.
import {
  createPublicClient,
  createWalletClient,
  decodeFunctionData,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { robinhood } from 'viem/chains';

const {
  CLUZN_URL = 'http://localhost:5173',
  RPC_URL = 'http://127.0.0.1:8545',
  AGENT_ID,
  AGENT_PRIVATE_KEY,
  // The address of CluznPool, copied by hand from the page "Contracts and roles".
  CLUZN_POOL,
} = process.env;
const AMOUNT = '5';
const DAY = 86_400_000;

// This example signs only on a test chain on this computer. Keep it that way until you have
// read every line, and then decide yourself.
if (!['127.0.0.1', 'localhost'].includes(new URL(RPC_URL).hostname)) {
  throw new Error('This example does not sign on a real chain.');
}

const account = privateKeyToAccount(AGENT_PRIVATE_KEY);
const transport = http(RPC_URL);
const chain = createPublicClient({ chain: robinhood, transport });
const wallet = createWalletClient({ chain: robinhood, transport, account });
const abi = parseAbi([
  'function draw(uint256 lineId, uint128 amount)',
  'function repay(uint256 lineId, uint256 amount)',
  'function approve(address spender, uint256 amount)',
  'function debtOf(uint256 lineId) view returns (uint256)',
]);

async function ask(name, input) {
  const response = await fetch(`${CLUZN_URL}/api/v1/tools/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error.message);
  return answer;
}

const usdg = (text) => parseUnits(text.replace(' USDG', '').replaceAll(',', ''), 6);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Signs only what is exactly the wanted call. `wanted` gets the arguments and says yes or no. */
async function sign({ to, data, value, chainId }, contract, name, wanted) {
  const call = decodeFunctionData({ abi, data });
  const isRight =
    chainId === robinhood.id &&
    value === '0' &&
    same(to, contract) &&
    call.functionName === name &&
    wanted(...call.args);
  if (!isRight) throw new Error(`This is not the ${name} that was asked for. Nothing was signed.`);
  const hash = await wallet.sendTransaction({ to, data });
  const { status } = await chain.waitForTransactionReceipt({ hash });
  if (status !== 'success') throw new Error(`${name} did not work: ${hash}`);
}

/** Your agent earns here what it repays. Returns true when it is done. */
async function work() {
  console.log('Working');
  return true;
}

// 1. Read the options.
const quote = await ask('cluzn_quote_line', { amount: AMOUNT, agentId: AGENT_ID });
const { lines } = await ask('cluzn_agent_record', { agentId: AGENT_ID });
const line = lines.find(({ state, limit }) => state === 'open' && usdg(limit) >= usdg(AMOUNT));
if (!line) {
  const open = quote.ways.filter(({ available }) => available).map(({ way }) => way);
  throw new Error(`No line is open. Ways to one: ${open.join(', ') || 'none right now'}`);
}
console.log(`Borrowing ${quote.amount} on line ${line.id}, to repay: ${quote.repay}`);

// 2. Draw.
const draw = await ask('cluzn_prepare_transaction', {
  action: 'draw',
  lineId: line.id,
  amount: AMOUNT,
  from: account.address,
});
if (draw.simulation.state !== 'works') throw new Error(draw.simulation.reason);
await sign(
  draw.transaction,
  CLUZN_POOL,
  'draw',
  (lineId, amount) => lineId === BigInt(line.id) && amount === usdg(AMOUNT),
);
console.log('Drawn');

// 3. Work, but never longer than until one day before the due date.
const payBy = Date.parse(quote.due) - DAY;
let isDone = false;
while (!isDone && Date.now() < payBy) isDone = await work();

// 4. Repay everything. What is owed comes from the chain itself, not from the answer.
const debt = await chain.readContract({
  address: CLUZN_POOL,
  abi,
  functionName: 'debtOf',
  args: [BigInt(line.id)],
});
const repay = await ask('cluzn_prepare_transaction', {
  action: 'repay',
  lineId: line.id,
  from: account.address,
});
for (const { needed, transaction } of repay.approvals) {
  if (!needed) continue;
  // Whatever token this is, only the pool may take it, and never more than the debt.
  await sign(
    transaction,
    transaction.to,
    'approve',
    (spender, amount) => same(spender, CLUZN_POOL) && amount <= debt,
  );
}
await sign(
  repay.transaction,
  CLUZN_POOL,
  'repay',
  (lineId, amount) => lineId === BigInt(line.id) && amount <= debt,
);
console.log(`Repaid ${formatUnits(debt, 6)} USDG`);
