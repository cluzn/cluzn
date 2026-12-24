// One state for the whole site: which wallet is connected, on which network, and who is signed in.
import { createStore } from '../lib/store.js';
import { CONNECTION, SESSION } from './storage.js';

/** @typedef {'idle' | 'connecting' | 'connected' | 'wrongNetwork' | 'signedIn' | 'error'} WalletStatus */
/**
 * @typedef {object} WalletState
 * @property {WalletStatus} status
 * @property {`0x${string}` | null} address
 * @property {number | null} chainId
 * @property {string | null} connector the name of the wallet
 * @property {boolean} signedIn also true on the wrong network
 * @property {string | null} error a sentence for the visitor
 */
/** @typedef {import('./connection.js').Connection} Connection */
/** @typedef {{ busy: boolean, connection: Connection, session: string | null, error: string | null }} Facts */

/** @type {Connection} */
const NONE = { status: 'disconnected', address: null, chainId: null, connector: null };
/** Written down instead of the address while the server has not confirmed the sign-out. */
const ENDING = 'ending';

const same = (/** @type {string | null} */ a, /** @type {string | null} */ b) =>
  a?.toLowerCase() === b?.toLowerCase();

/** @param {Facts} facts @param {number} ownChain @returns {WalletState} */
export function describe({ busy, connection, session, error }, ownChain) {
  const { address, chainId, connector } = connection;
  const signedIn = address !== null && session !== null && same(session, address);
  /** @type {WalletStatus} */
  let status = 'idle';
  if (address) {
    if (chainId !== ownChain) status = 'wrongNetwork';
    else status = signedIn ? 'signedIn' : 'connected';
  } else if (busy) status = 'connecting';
  else if (error) status = 'error';
  return { status, address, chainId, connector, signedIn, error };
}

/**
 * @param {object} parts
 * @param {() => Promise<import('./client.js').Client>} parts.load
 * @param {typeof import('./session.js').session} parts.server
 * @param {number} parts.chainId
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} parts.storage shared by all tabs
 * @param {Pick<BroadcastChannel, 'postMessage' | 'addEventListener'>} parts.channel reaches the other tabs
 */
export function createWallet({ load, server, chainId, storage, channel }) {
  /** @type {Facts} */
  let facts = { busy: false, connection: NONE, session: null, error: null };
  const store = createStore(describe(facts, chainId));
  /** @type {import('./client.js').Client | null} */
  let client = null;
  /** @type {Promise<import('./client.js').Client> | null} */
  let starting = null;
  /** True while this tab only repeats what another one did. */
  let repeating = false;
  /** Sign-in and sign-out never overlap, or the late answer of one would undo the other. */
  let queue = Promise.resolve();
  /** @type {Promise<void> | null} */
  let ending = null;

  /** @param {Partial<Facts>} change */
  const set = (change) => {
    facts = { ...facts, ...change };
    const next = describe(facts, chainId);
    if (JSON.stringify(next) !== JSON.stringify(store.get())) store.set(next);
  };
  /** @param {{ type: 'connected' | 'disconnected' | 'signed-out' } | { type: 'signed-in', address: string }} message */
  const tell = (message) => {
    if (!repeating) channel.postMessage(message);
  };
  /** @template T @param {() => Promise<T>} work @returns {Promise<T>} */
  const inTurn = (work) => {
    const result = queue.then(work);
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  };

  /** Ends the session here at once, and on the server as soon as it answers. */
  const endSession = () => {
    set({ session: null });
    if (repeating) return Promise.resolve();
    storage.setItem(SESSION, ENDING);
    tell({ type: 'signed-out' });
    // A disconnect is reported from several sides at once. One request is enough.
    ending ??= inTurn(async () => {
      try {
        await server.signOut();
        if (storage.getItem(SESSION) === ENDING) storage.removeItem(SESSION);
      } catch (error) {
        // The mark stays, and the next page tries again.
        console.warn('The session could not be ended on the server yet', error);
      } finally {
        ending = null;
      }
    });
    return ending;
  };

  /** @param {string} address */
  const findSession = async (address) => {
    const known = storage.getItem(SESSION);
    // Without a mark nobody signed in on this browser, and the server need not be asked.
    if (!known) return;
    if (!same(known, address)) {
      await endSession();
      return;
    }
    try {
      const who = await inTurn(() => server.whoAmI());
      if (!same(facts.connection.address, address)) return;
      if (same(who, address)) set({ session: who });
      else storage.removeItem(SESSION);
    } catch (error) {
      console.warn('The session could not be checked', error);
    }
  };

  /** @param {Connection} next */
  const onConnection = (next) => {
    if (next.status === 'connecting') return;
    const before = facts.connection.address;
    const changed = !same(before, next.address);
    set({ connection: next, ...(next.address && { error: null }) });
    if (!changed) return;
    if (next.address) {
      storage.setItem(CONNECTION, '1');
      tell({ type: 'connected' });
    } else {
      storage.removeItem(CONNECTION);
      tell({ type: 'disconnected' });
    }
    // Another account must never act with the session of the last one.
    const known = storage.getItem(SESSION);
    // Another tab may already have signed in with the new one.
    if (before && known && !same(known, next.address)) void endSession();
    else if (next.address) void findSession(next.address);
  };

  const start = () => {
    starting ??= (async () => {
      const loaded = await load();
      loaded.watch(onConnection);
      client = loaded;
      await loaded.ready;
      onConnection(loaded.current());
      return loaded;
    })().catch((error) => {
      starting = null;
      throw error;
    });
    return starting;
  };

  /** Shows "Connecting" while the work runs. @param {() => Promise<unknown>} work */
  const whileBusy = async (work) => {
    if (facts.busy) return;
    set({ busy: true, error: null });
    try {
      await work();
    } finally {
      set({ busy: false });
    }
  };

  channel.addEventListener('message', async (event) => {
    const { data } = /** @type {MessageEvent} */ (event);
    const { address } = facts.connection;
    if (data?.type === 'signed-out') set({ session: null });
    else if (data?.type === 'signed-in') {
      if (same(address, data.address)) set({ session: data.address });
    } else if (data?.type === 'connected') {
      if (!address && client) await client.reconnect();
      else if (!address) await api.resume();
    } else if (data?.type === 'disconnected' && address && client) {
      repeating = true;
      try {
        await client.disconnect();
      } catch (error) {
        console.warn('The wallet could not be disconnected in this tab', error);
      } finally {
        repeating = false;
      }
    }
  });

  const api = {
    get: store.get,
    subscribe: store.subscribe,
    /** The loaded wallet code, for reading the chain and sending transactions. */
    client: start,

    /** Loads the wallet code quietly and picks up an earlier connection. */
    async resume() {
      const earlier = storage.getItem(CONNECTION) !== null;
      if (storage.getItem(SESSION) === ENDING) void endSession();
      try {
        if (earlier) await whileBusy(start);
        else await start();
      } catch (error) {
        // Nobody asked for anything yet. A press on the button says what is wrong.
        console.warn('Wallets could not be loaded', error);
      }
    },

    /** Lets the visitor choose a wallet. */
    async connect() {
      if (facts.connection.address) return;
      await whileBusy(async () => {
        try {
          const { open } = await start();
          if (!facts.connection.address) await open();
        } catch (error) {
          console.warn('Connecting did not work', error);
          set({ error: 'Wallets could not be loaded. Check your connection and try again.' });
        }
      });
    },

    /** Also ends the session. */
    async disconnect() {
      const loaded = await start();
      const ended = storage.getItem(SESSION) ? endSession() : null;
      await loaded.disconnect();
      onConnection(loaded.current());
      await ended;
    },

    async switchNetwork() {
      const loaded = await start();
      await loaded.switchNetwork();
      onConnection(loaded.current());
    },

    /** Asks for a signature and opens a session. Throws when it did not work. */
    async signIn() {
      const { status, address } = store.get();
      if (status === 'signedIn') return;
      if (status !== 'connected' || !address || !client) {
        throw new Error('A connected wallet on the right network is needed to sign in');
      }
      const { signMessage } = client;
      // Not in the queue: a wallet that never answers must not hold up everything after it.
      const proof = await server.prove({
        address,
        chainId,
        sign: (text) => signMessage(address, text),
      });
      const isStillHere = () => same(facts.connection.address, address);
      await inTurn(async () => {
        if (!isStillHere()) return;
        await server.signIn(proof);
        if (!isStillHere()) {
          // The account changed while the server answered. Its session must not stay open.
          await server.signOut();
          return;
        }
        storage.setItem(SESSION, address.toLowerCase());
        set({ session: address });
        tell({ type: 'signed-in', address });
      });
    },

    signOut: endSession,

    /** For when the server says that the session is over, which happens after seven days. */
    sessionLost() {
      storage.removeItem(SESSION);
      set({ session: null });
      tell({ type: 'signed-out' });
    },

    async signOutEverywhere() {
      await inTurn(() => server.signOutEverywhere());
      storage.removeItem(SESSION);
      set({ session: null });
      tell({ type: 'signed-out' });
    },
  };
  return api;
}
/** @typedef {ReturnType<typeof createWallet>} Wallet */
