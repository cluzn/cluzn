// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBalances, UNKNOWN } from '../../src/wallet/balances.js';
import { createWallet } from '../../src/wallet/state.js';

const OURS = 46630;
const A = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const B = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const LOCKED = { status: 'disconnected', address: null, chainId: null, connector: null };

/** @param {string} address @param {number} [chainId] @returns {any} */
const on = (address, chainId = OURS) => ({
  status: 'connected',
  address,
  chainId,
  connector: 'Test wallet',
});

/** Several tabs of one browser share storage, channel, cookie and wallet. */
function browser() {
  /** @type {Map<string, string>} */
  const kept = new Map();
  const storage = {
    getItem: (/** @type {string} */ key) => kept.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => void kept.set(key, value),
    removeItem: (/** @type {string} */ key) => void kept.delete(key),
  };
  /** @type {{ tab: object, listener: (event: any) => void }[]} */
  const listeners = [];
  /** @type {{ session: string | null }} */
  const cookie = { session: null };
  const server = {
    whoAmI: vi.fn(async () => cookie.session),
    prove: vi.fn(async ({ address, sign }) => {
      await sign('message');
      return { address };
    }),
    signIn: vi.fn(async ({ address }) => {
      cookie.session = address.toLowerCase();
    }),
    signOut: vi.fn(async () => {
      cookie.session = null;
    }),
    signOutEverywhere: vi.fn(async () => {
      cookie.session = null;
    }),
  };

  /** @param {{ start?: any, choose?: any, load?: any }} [options] choose: what the visitor picks in the window */
  function tab({ start = LOCKED, choose = on(A), load } = {}) {
    let connection = start;
    /** @type {(next: any) => void} */
    let listener = () => {};
    /** What the wallet itself reports. */
    const change = (/** @type {any} */ next) => {
      connection = next;
      listener(next);
    };
    const client = {
      ready: Promise.resolve(),
      current: () => connection,
      watch: (/** @type {any} */ fn) => {
        listener = fn;
      },
      open: vi.fn(async () => {
        if (choose) change(choose);
      }),
      reconnect: vi.fn(async () => change(on(A))),
      disconnect: vi.fn(async () => change(LOCKED)),
      switchNetwork: vi.fn(async () => change({ ...connection, chainId: OURS })),
      signMessage: vi.fn(async () => '0x'),
      reader: vi.fn(),
      write: vi.fn(),
    };
    const key = {};
    const wallet = createWallet({
      load: load ?? (async () => client),
      server: /** @type {any} */ (server),
      chainId: OURS,
      storage,
      channel: {
        postMessage: (data) => {
          for (const other of listeners) if (other.tab !== key) other.listener({ data });
        },
        addEventListener: (/** @type {string} */ _type, /** @type {any} */ fn) =>
          listeners.push({ tab: key, listener: fn }),
      },
    });
    return { wallet, client, change };
  }
  return { tab, storage, server, cookie };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the wallet state', () => {
  it('goes from idle over connecting to connected and signed in', async () => {
    const { tab, server } = browser();
    const { wallet, client } = tab();
    /** @type {string[]} */
    const seen = [wallet.get().status];
    wallet.subscribe(
      ({ status }) => status,
      (status) => seen.push(status),
    );
    await wallet.connect();
    await wallet.signIn();
    expect(seen).toEqual(['idle', 'connecting', 'connected', 'signedIn']);
    expect(wallet.get()).toMatchObject({ address: A, chainId: OURS, connector: 'Test wallet' });
    expect(client.signMessage).toHaveBeenCalledWith(A, 'message');
    expect(server.whoAmI).not.toHaveBeenCalled();
  });

  it('goes back to idle when the window is closed without a choice', async () => {
    const { wallet } = browser().tab({ choose: null });
    await wallet.connect();
    expect(wallet.get().status).toBe('idle');
  });

  it('says so when the wallet code cannot be loaded, and a second press tries again', async () => {
    let broken = true;
    const place = browser();
    const good = place.tab();
    const { wallet } = place.tab({
      load: async () => {
        if (broken) throw new Error('offline');
        return good.client;
      },
    });
    await wallet.connect();
    expect(wallet.get()).toMatchObject({
      status: 'error',
      error: /** @type {any} */ (expect.stringMatching(/again/)),
    });
    broken = false;
    await wallet.connect();
    expect(wallet.get()).toMatchObject({ status: 'connected', error: null });
  });

  it('knows the wrong network, and keeps the session over it', async () => {
    const { wallet, change } = browser().tab({ choose: on(A, 1) });
    await wallet.connect();
    expect(wallet.get().status).toBe('wrongNetwork');
    await expect(wallet.signIn()).rejects.toThrow();
    await wallet.switchNetwork();
    expect(wallet.get().status).toBe('connected');
    await wallet.signIn();
    change(on(A, 1));
    expect(wallet.get()).toMatchObject({ status: 'wrongNetwork', signedIn: true });
    change(on(A));
    expect(wallet.get().status).toBe('signedIn');
  });

  it('ends the session at once when the account changes', async () => {
    const { tab, server, cookie } = browser();
    const { wallet, change } = tab();
    await wallet.connect();
    await wallet.signIn();
    change(on(B));
    expect(wallet.get()).toMatchObject({ status: 'connected', address: B, signedIn: false });
    await settled();
    expect(server.signOut).toHaveBeenCalledTimes(1);
    expect(cookie.session).toBeNull();
  });

  it('does not keep a session that arrives after the account changed', async () => {
    const { tab, server, cookie } = browser();
    const { wallet, change } = tab();
    await wallet.connect();
    server.signIn.mockImplementationOnce(async () => {
      change(on(B));
      cookie.session = A.toLowerCase();
    });
    await wallet.signIn();
    expect(wallet.get().signedIn).toBe(false);
    expect(cookie.session).toBeNull();
  });

  it('drops a signature of the last account, and does not wait for one that never comes', async () => {
    const { tab, server, cookie } = browser();
    const { wallet, client, change } = tab();
    await wallet.connect();
    client.signMessage.mockImplementationOnce(async () => {
      change(on(B));
      return '0x';
    });
    await wallet.signIn();
    expect(server.signIn).not.toHaveBeenCalled();

    client.signMessage.mockImplementationOnce(() => new Promise(() => {}));
    void wallet.signIn();
    await settled();
    change(on(A));
    await wallet.signIn();
    expect(cookie.session).toBe(A.toLowerCase());
  });

  it('ends everything when the wallet disconnects by itself', async () => {
    const { tab, cookie } = browser();
    const { wallet, change } = tab();
    await wallet.connect();
    await wallet.signIn();
    change(LOCKED);
    await settled();
    expect(wallet.get()).toMatchObject({ status: 'idle', address: null });
    expect(cookie.session).toBeNull();
  });

  it('picks up connection and session after a reload, without asking anything', async () => {
    const { tab } = browser();
    const first = tab();
    await first.wallet.connect();
    await first.wallet.signIn();
    const next = tab({ start: on(A) });
    await next.wallet.resume();
    await settled();
    expect(next.wallet.get().status).toBe('signedIn');
    expect(next.client.open).not.toHaveBeenCalled();
    expect(next.client.signMessage).not.toHaveBeenCalled();
  });

  it('stays quiet when the wallet is locked after a reload, and signed in once it opens', async () => {
    const { tab, server } = browser();
    const first = tab();
    await first.wallet.connect();
    await first.wallet.signIn();
    const next = tab({ start: LOCKED });
    await next.wallet.resume();
    expect(next.wallet.get()).toMatchObject({ status: 'idle', error: null });
    expect(server.signOut).not.toHaveBeenCalled();
    next.change(on(A));
    await settled();
    expect(next.wallet.get().status).toBe('signedIn');
  });

  it('ends an old session when the wallet comes back with another account', async () => {
    const { tab, cookie } = browser();
    const first = tab();
    await first.wallet.connect();
    await first.wallet.signIn();
    const next = tab({ start: on(B) });
    await next.wallet.resume();
    await settled();
    expect(next.wallet.get().status).toBe('connected');
    expect(cookie.session).toBeNull();
  });

  it('ends the session later when the server could not be reached', async () => {
    const { tab, server, cookie } = browser();
    const first = tab();
    await first.wallet.connect();
    await first.wallet.signIn();
    server.signOut.mockRejectedValueOnce(new Error('offline'));
    await first.wallet.disconnect();
    expect(first.wallet.get().signedIn).toBe(false);
    expect(cookie.session).not.toBeNull();
    await tab().wallet.resume();
    await settled();
    expect(cookie.session).toBeNull();
  });

  it('keeps several tabs the same', async () => {
    const { tab, server } = browser();
    const [one, two] = [tab(), tab()];
    await two.wallet.resume();
    await one.wallet.connect();
    await settled();
    expect(two.wallet.get().status).toBe('connected');
    await one.wallet.signIn();
    expect(two.wallet.get().status).toBe('signedIn');
    await one.wallet.signOut();
    expect(two.wallet.get().status).toBe('connected');
    await one.wallet.signIn();
    server.signOut.mockClear();
    await one.wallet.disconnect();
    await settled();
    expect(two.wallet.get()).toMatchObject({ status: 'idle', signedIn: false });
    expect(server.signOut).toHaveBeenCalledTimes(1);
  });

  it('forgets a session that the server ended', async () => {
    const { tab, storage } = browser();
    const { wallet } = tab();
    await wallet.connect();
    await wallet.signIn();
    wallet.sessionLost();
    expect(wallet.get().status).toBe('connected');
    expect(storage.getItem('cluzn.session')).toBeNull();
    await wallet.signIn();
    await wallet.signOutEverywhere();
    expect(wallet.get().signedIn).toBe(false);
  });

  it('passes a refused signature on and stays connected', async () => {
    const { wallet, client } = browser().tab();
    await wallet.connect();
    client.signMessage.mockRejectedValueOnce(new Error('no'));
    await expect(wallet.signIn()).rejects.toThrow('no');
    expect(wallet.get().status).toBe('connected');
    await wallet.signIn();
    expect(wallet.get().status).toBe('signedIn');
  });
});

describe('the balances', () => {
  it('follow the account, confirmed transactions and the visible page', async () => {
    const { wallet, change } = browser().tab();
    /** @type {() => void} */
    let confirmed = () => {};
    let eth = 0n;
    const read = vi.fn(async () => ({ eth: (eth += 1n), usdg: null, clzn: null }));
    const balances = createBalances(wallet, { onConfirmed: (fn) => (confirmed = fn), read });
    await wallet.connect();
    await settled();
    expect(balances.get().eth).toBe(1n);
    confirmed();
    await settled();
    expect(balances.get().eth).toBe(2n);
    document.dispatchEvent(new Event('visibilitychange'));
    await settled();
    expect(balances.get().eth).toBe(3n);
    read.mockRejectedValueOnce(new Error('down'));
    confirmed();
    await settled();
    expect(balances.get()).toEqual(UNKNOWN);
    change(LOCKED);
    expect(balances.get()).toEqual(UNKNOWN);
  });

  it('never show the answer for the last account', async () => {
    const { wallet, change } = browser().tab();
    /** @type {((value: any) => void)[]} */
    const answers = [];
    const read = () => new Promise((resolve) => answers.push(resolve));
    const balances = createBalances(wallet, { onConfirmed: () => {}, read });
    await wallet.connect();
    await settled();
    change(on(B));
    await settled();
    answers[1]({ eth: 2n, usdg: null, clzn: null });
    answers[0]({ eth: 1n, usdg: null, clzn: null });
    await settled();
    expect(balances.get().eth).toBe(2n);
  });
});
