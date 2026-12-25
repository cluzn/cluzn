// Connects to the remote server, lists the functions and calls one of them.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const CLUZN = process.env.CLUZN_URL ?? 'http://localhost:5173';

const client = new Client({ name: 'my-agent', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL('/api/mcp', CLUZN)));

const { tools } = await client.listTools();
console.log(tools.map(({ name }) => name).join('\n'));

const answer = await client.callTool({
  name: 'cluzn_quote_line',
  arguments: { amount: '5' },
});
// The text is for people and models, structuredContent is for your code.
console.log(answer.content[0].text);
if (!answer.isError) console.log(answer.structuredContent.repay);

await client.close();
