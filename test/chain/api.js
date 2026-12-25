// The whole API behind an address on this computer, with the chain in memory and a database that is only
// a few lists. test/db has the tests with a real one.
import { createServer } from 'node:http';
import { createPublicClient, custom, parseUnits } from 'viem';
import { robinhood } from 'viem/chains';
import { fakeServices } from '../services.js';
import { listen } from './serve.js';
import { usd } from './local.js';

/** Must be imported after VITE_CHAIN is set, because the config reads it once. */
const load = async () => ({
  ...(await import('../../server/create-app.js')),
  ...(await import('../../server/keys.js')),
  ...(await import('../../server/node-adapter.js')),
  writes: await import('../../src/chain/writes.js'),
});

const OWNER = `0x${'11'.repeat(20)}`;

/** @param {import('./local.js').LocalChain} chain */
export async function startApi(chain) {
  const { createApp, createKey, toNodeListener, writes } = await load();
  /** @type {import('viem').PublicClient} */
  const client = /** @type {any} */ (
    createPublicClient({
      chain: robinhood,
      transport: custom(chain.provider, { retryCount: 0 }),
      batch: { multicall: { batchSize: 32_768, wait: 4 } },
      cacheTime: 0,
    })
  );
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {Map<string, { id: string, scopes: string[] }>} */
  const keys = new Map();
  /** @type {any[]} */
  let loans = [];
  const agent = { agent_id: '1', name: 'Atlas', owner: OWNER, score: 55, active: true };
  const block = async () => {
    const { number, timestamp } = await client.getBlock();
    return { last_block: String(number), updated_at: new Date(Number(timestamp) * 1000) };
  };

  /** @param {TemplateStringsArray} strings @param {...any} values */
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    if (text.includes('INTO rate_limits')) {
      const count = (counts.get(values[0]) ?? 0) + 1;
      counts.set(values[0], count);
      return [{ count, wait: 1_800 }];
    }
    if (text.includes('FROM api_keys WHERE key_hash')) {
      const key = keys.get(values[0]);
      return key ? [{ ...key, stale: false }] : [];
    }
    if (text.includes('AS total\n      FROM agents')) return [{ total: 1 }];
    if (text.includes('WITH ranks')) return [agent];
    if (text.includes("IN ('LoanCleared', 'Defaulted')")) return loans;
    if (text.includes('indexer_state')) return [await block()];
    return [];
  };

  /** Known only after the port is. @type {{ handle?: ReturnType<typeof createApp>['handle'] }} */
  const app = {};
  const server = createServer(
    toNodeListener(
      (request, from) => /** @type {any} */ (app).handle(request, from),
      'http://localhost',
    ),
  );
  const url = `http://127.0.0.1:${await listen(server)}`;
  app.handle = createApp({
    services: fakeServices({
      db: /** @type {any} */ ({ sql }),
      chain: robinhood,
      client,
      deployed: true,
    }),
    origins: [url],
    ipSecret: 'test',
    secure: false,
  }).handle;

  /** Sends the steps of the app. @param {`0x${string}`} account @param {import('../../src/wallet/tx.js').Step[]} steps */
  async function does(account, steps) {
    for (const { prepare, write } of steps) {
      const context = /** @type {any} */ ({ account, reader: client });
      const prepared = await prepare?.(context);
      if (typeof prepared === 'symbol') continue;
      const hash = await chain.wallet.writeContract(
        /** @type {any} */ ({ ...write(prepared, context), account, chain: robinhood }),
      );
      const { status } = await client.waitForTransactionReceipt({ hash });
      if (status !== 'success') throw new Error('A step of the story did not work');
    }
  }

  return {
    url,
    counts,
    does,
    writes,
    /** @param {string[]} scopes */
    addKey(scopes) {
      const { secret, hash } = createKey();
      keys.set(hash, { id: hash.slice(0, 8), scopes });
      return { secret, revoke: () => keys.delete(hash) };
    },
    /** One agent with a line of 20 USDG and a loan that it repaid, and one GPU for sale. */
    async tell() {
      const [owner, lender, sponsor] = await Promise.all(
        ['11', '22', '33'].map((pair) => chain.actAs(/** @type {any} */ (`0x${pair.repeat(20)}`))),
      );
      for (const account of [owner, lender, sponsor]) await chain.giveUsdg(account, 600);
      await does(lender, writes.lend(usd(500)));
      await does(owner, writes.register('Atlas', ''));
      await does(sponsor, writes.invite(1n, usd(20), usd(20.4)));
      await does(owner, writes.draw(1n, usd(5)));
      await chain.wait(2 * 86_400);
      await does(owner, writes.repay(1n, usd(5.1)));
      await chain.asAdmin('CluznCompute', 'addGpu', 'RTX 4090', parseUnits('0.55', 6));
      const { updated_at: time } = await block();
      loans = [
        {
          name: 'LoanCleared',
          tx_hash: '0x1',
          block_time: time,
          line_id: '1',
          amount: '5000000',
          on_time: true,
          counted: true,
          total: 1,
        },
      ];
      return { owner, lender, sponsor };
    },
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
/** @typedef {Awaited<ReturnType<typeof startApi>>} Api */
