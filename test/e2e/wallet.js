// A wallet for tests: an EIP-1193 provider in the page, whose answers come from here. The keys are made
// for one test and never had anything on them.
import { test as base, expect } from '@playwright/test';
import { encodeFunctionResult, multicall3Abi, numberToHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

export const OURS = 46630;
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

  /** @param {import('@playwright/test').BrowserContext} context */
  constructor(context) {
    this.context = context;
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
      default:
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

/** Answers for the chain: 1.5 ETH for everybody. @param {{ id: number, method: string }} call */
function chainAnswer({ id, method }) {
  const result =
    method === 'eth_call'
      ? encodeFunctionResult({
          abi: multicall3Abi,
          functionName: 'aggregate3',
          result: [{ success: true, returnData: numberToHex(15n * 10n ** 17n, { size: 32 }) }],
        })
      : numberToHex(method === 'eth_chainId' ? OURS : 100);
  return { jsonrpc: '2.0', id, result };
}

/** @type {import('@playwright/test').TestType<any, any>} */
export const test = base.extend(
  /** @type {any} */ ({
    /** Set them to false to see what happens without the service of Reown, or without its relay. */
    reown: [true, { option: true }],
    relay: [true, { option: true }],
    wallet: async (
      /** @type {any} */ { context, reown, relay },
      /** @type {(wallet: TestWallet) => Promise<void>} */ use,
    ) => {
      const wallet = new TestWallet(context);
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
          if (url.hostname.startsWith('rpc.testnet.')) {
            const body = route.request().postDataJSON();
            const json = Array.isArray(body) ? body.map(chainAnswer) : chainAnswer(body);
            return route.fulfill({ json, headers });
          }
          if (reown && url.hostname === 'api.web3modal.org') {
            return route.fulfill({ json: { data: [], count: 0, features: [] }, headers });
          }
          return route.abort();
        },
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
        page.on('pageerror', (/** @type {Error} */ error) => all.push(error.message));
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
