// Asks what a loan costs and which of the four ways to a line is open.
const CLUZN = process.env.CLUZN_URL ?? 'http://localhost:5173';

async function ask(name, input) {
  const response = await fetch(`${CLUZN}/api/v1/tools/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error.message);
  return answer;
}

const quote = await ask('cluzn_quote_line', { amount: '5' });
console.log(`Fee ${quote.fee}, to repay ${quote.repay} by ${quote.due}`);
for (const { way, available, reasons } of quote.ways) {
  const missing = reasons.filter(({ passed }) => !passed).map(({ rule }) => rule);
  console.log(`${way}: ${available ? 'open' : `closed, because of: ${missing.join(', ')}`}`);
}
