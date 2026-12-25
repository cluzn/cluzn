// A wallet for tests: an EIP-1193 provider in the page, whose answers come from here. The keys are made
// for one test and never had anything on them.
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { test as base, expect } from '@playwright/test';
import { numberToHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { startLocalChain } from '../chain/local.js';

export const OURS = 4663;
export const NAME = 'Test Wallet';
const ICON =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"%3E%3Cpath fill="%2334C77B" d="M0 0h8v8H0z"/%3E%3C/svg%3E';

/** @param {string} method @param {number} code */
const refusal = (method, code) => ({ error: { code, message: `${method} refused` } });

export class TestWallet {
  accounts = [generatePrivateKey(), generatePrivateKey()].map((key) => privateKeyToAccount(key));
  active = 0;
  chainId = OURS;
  /** The networks it knows. */
  known = new Set([1, OURS]);
  /** Whether the site may see the accounts. */
  allowed = false;
  /** Methods the visitor says no to. @type {Set<string>} */
  refuses = new Set();
  /** Methods it does not have. @type {Set<string>} */
  lacks = new Set();
  /** @type {string[]} */
  asked = [];

  /**
   * @param {import('@playwright/test').BrowserContext} context
   * @param {import('../chain/local.js').LocalChain} chain
   */
  constructor(context, chain) {
    this.context = context;
    this.chain = chain;
  }

  get address() {
    return this.accounts[this.active].address;
  }
  get short() {
    return `${this.address.slice(0, 6)}…${this.address.slice(-4)}`;
  }

  /** @param {{ method: string, params?: any[] }} request @returns {Promise<{ result?: unknown, error?: object }>} */
  async answer({ method, params = [] }) {
    this.asked.push(method);
    if (this.refuses.has(method)) return refusal(method, 4001);
    if (this.lacks.has(method)) return refusal(method, 4200);
    switch (method) {
      case 'eth_chainId':
        return { result: numberToHex(this.chainId) };
      case 'eth_requestAccounts':
      case 'wallet_requestPermissions':
        this.allowed = true;
        return { result: method === 'eth_requestAccounts' ? [this.address] : [] };
      case 'eth_accounts':
        return { result: this.allowed ? [this.address] : [] };
      case 'wallet_revokePermissions':
        this.allowed = false;
        return { result: null };
      case 'personal_sign':
        return {
          result: await this.accounts[this.active].signMessage({ message: { raw: params[0] } }),
        };
      case 'wallet_switchEthereumChain': {
        const wanted = Number(params[0].chainId);
        if (!this.known.has(wanted)) return refusal(method, 4902);
        await this.setChain(wanted);
        return { result: null };
      }
      case 'wallet_addEthereumChain':
        this.known.add(Number(params[0].chainId));
        await this.setChain(Number(params[0].chainId));
        return { result: null };
      case 'eth_sendTransaction':
        // Sent to the chain in memory without a signature. There is nothing that a real one would take.
        if (params[0].from.toLowerCase() !== this.address.toLowerCase()) {
          return refusal(method, 4100);
        }
        return chainAnswer(this.chain, { id: 0, method, params });
      default:
        if (method.startsWith('eth_')) return chainAnswer(this.chain, { id: 0, method, params });
        return refusal(method, 4200);
    }
  }

  /** What the wallet reports to every open page. @param {string} name @param {unknown} value */
  async emit(name, value) {
    await Promise.all(
      this.context
        .pages()
        .map((page) =>
          page.evaluate(
            ([event, data]) => /** @type {any} */ (window).ethereumTest?.(event, data),
            [name, value],
          ),
        ),
    );
  }
  /** @param {number} chainId */
  async setChain(chainId) {
    this.chainId = chainId;
    await this.emit('chainChanged', numberToHex(chainId));
  }
  /** @param {number} index */
  async setAccount(index) {
    this.active = index;
    await this.emit('accountsChanged', [this.address]);
  }
  async lock() {
    this.allowed = false;
    await this.emit('accountsChanged', []);
  }
}

/** Runs in the page before its own scripts. @param {{ name: string, icon: string }} info */
function announce({ name, icon }) {
  if (window.top !== window) return;
  /** @type {Record<string, Set<(data: unknown) => void>>} */
  const listeners = {};
  const provider = {
    on(/** @type {string} */ event, /** @type {any} */ fn) {
      (listeners[event] ??= new Set()).add(fn);
      return provider;
    },
    removeListener(/** @type {string} */ event, /** @type {any} */ fn) {
      listeners[event]?.delete(fn);
      return provider;
    },
    async request(/** @type {object} */ request) {
      const { result, error } = await /** @type {any} */ (window).testWalletRequest(request);
      if (error) throw Object.assign(new Error(error.message), error);
      return result;
    },
  };
  Object.assign(window, {
    ethereumTest: (/** @type {string} */ event, /** @type {unknown} */ data) => {
      for (const fn of [...(listeners[event] ?? [])]) fn(data);
    },
  });
  const detail = Object.freeze({
    info: { uuid: crypto.randomUUID(), name, icon, rdns: 'test.cluzn.wallet' },
    provider,
  });
  const tell = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  window.addEventListener('eip6963:requestProvider', tell);
  tell();
}

/** The hosts of src/chain/transports.js. Everything else outside this computer is cut off. */
const RPC_HOSTS = ['rpc.mainnet.chain.robinhood.com', 'rpc.walletconnect.org'];

/**
 * Answers for the chain, from the one in memory. No request of a test reaches a real one.
 *
 * @param {import('../chain/local.js').LocalChain} chain
 * @param {{ id: number, method: string, params?: any[] }} call
 */
async function chainAnswer({ provider }, { id, method, params }) {
  try {
    return { jsonrpc: '2.0', id, result: await provider.request({ method, params }) };
  } catch (error) {
    const { message, data, code = -32000 } = /** @type {any} */ (error);
    // Hardhat packs what the contract answered into an object. A real node sends it as it is.
    return { jsonrpc: '2.0', id, error: { code, message, data: data?.data ?? data } };
  }
}

/** @type {import('@playwright/test').TestType<any, any>} */
export const test = base.extend(
  /** @type {any} */ ({
    /** Set them to false to see what happens without the service of Reown, or without its relay. */
    reown: [true, { option: true }],
    relay: [true, { option: true }],
    /** One chain for each worker. Every test gets it as it was at the start. */
    sharedChain: [
      async (
        /** @type {object} */ {},
        /** @type {(chain: import('../chain/local.js').LocalChain) => Promise<void>} */ use,
      ) => use(await startLocalChain()),
      { scope: 'worker' },
    ],
    /** Where the chain answers over HTTP, for the API. @type {any} */
    chainPort: [
      async (
        /** @type {any} */ { sharedChain },
        /** @type {(port: string) => Promise<void>} */ use,
      ) => {
        const server = createServer(async (request, response) => {
          const body = JSON.parse(await text(request));
          const answer = Array.isArray(body)
            ? await Promise.all(body.map((call) => chainAnswer(sharedChain, call)))
            : await chainAnswer(sharedChain, body);
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(answer));
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(null)));
        await use(String(/** @type {import('node:net').AddressInfo} */ (server.address()).port));
        server.close();
      },
      { scope: 'worker' },
    ],
    chain: async (
      /** @type {any} */ { sharedChain },
      /** @type {(chain: import('../chain/local.js').LocalChain) => Promise<void>} */ use,
    ) => {
      const clean = await sharedChain.snapshot();
      await use(sharedChain);
      await sharedChain.restore(clean);
    },
    /** Set it to true and the network stops answering. */
    outage: async (
      /** @type {object} */ {},
      /** @type {(outage: { chain: boolean }) => Promise<void>} */ use,
    ) => use({ chain: false }),
    wallet: async (
      /** @type {any} */ { context, chain, chainPort, outage, reown, relay },
      /** @type {(wallet: TestWallet) => Promise<void>} */ use,
    ) => {
      const wallet = new TestWallet(context, chain);
      for (const { address } of wallet.accounts) await chain.actAs(address);
      await context.exposeFunction('testWalletRequest', (/** @type {any} */ request) =>
        wallet.answer(request),
      );
      await context.addInitScript(announce, { name: NAME, icon: ICON });
      await context.route(
        (/** @type {URL} */ url) => url.protocol.startsWith('http') && url.hostname !== 'localhost',
        async (/** @type {import('@playwright/test').Route} */ route) => {
          const url = new URL(route.request().url());
          const headers = {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': '*',
          };
          if (route.request().method() === 'OPTIONS')
            return route.fulfill({ status: 204, headers });
          const body = route.request().method() === 'POST' ? route.request().postDataJSON() : null;
          // Reown asks the second host for names and pictures as well.
          if (RPC_HOSTS.includes(url.hostname) && body && !outage.chain) {
            const json = Array.isArray(body)
              ? await Promise.all(body.map((call) => chainAnswer(chain, call)))
              : await chainAnswer(chain, body);
            return route.fulfill({
              body: JSON.stringify(json),
              contentType: 'application/json',
              headers,
            });
          }
          if (reown && url.hostname === 'api.web3modal.org') {
            return route.fulfill({ json: { data: [], count: 0, features: [] }, headers });
          }
          return route.abort();
        },
      );
      // The API asks this very chain, so it is told where to find it.
      await context.route('**/api/**', (/** @type {any} */ route) =>
        route.continue({ headers: { ...route.request().headers(), 'x-test-chain': chainPort } }),
      );
      if (!relay) {
        await context.routeWebSocket(/walletconnect/, (/** @type {any} */ socket) =>
          socket.close(),
        );
      }
      await use(wallet);
    },
    /** Everything the page complained about, except for hosts that the tests switch off. */
    complaints: [
      async (/** @type {any} */ { page }, /** @type {(all: string[]) => Promise<void>} */ use) => {
        /** @type {string[]} */
        const all = [];
        page.on('pageerror', (/** @type {Error} */ error) => {
          // The browser itself says this when a test leaves a page before it has finished fading in.
          if (!error.message.startsWith('Transition was aborted')) all.push(error.message);
        });
        page.on('console', (/** @type {import('@playwright/test').ConsoleMessage} */ message) => {
          const text = message.text();
          // Reown sends its statistics even with them turned off. Our rules stop that, as they should.
          if (
            /Content Security Policy|Refused to/i.test(text) &&
            !text.includes('//pulse.walletc')
          ) {
            all.push(text);
          }
        });
        await use(all);
        expect(all).toEqual([]);
      },
      { auto: true },
    ],
  }),
);
export { expect };

/** The button that is on screen now. On a phone it is in the menu. @param {import('@playwright/test').Page} page */
export async function walletButton(page) {
  const menu = page.locator('[data-menu-open]');
  if ((await menu.isVisible()) && !(await page.locator('.menu[open]').isVisible())) {
    await menu.click();
  }
  return page.locator('[data-wallet]:visible');
}

/** @param {import('@playwright/test').Page} page */
export async function connect(page) {
  await (await walletButton(page)).click();
  await page.locator('w3m-modal').getByText(NAME).click();
}
