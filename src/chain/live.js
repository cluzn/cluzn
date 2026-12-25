// Keeps the numbers on screen fresh. One watcher for the whole page asks for the newest block, and after
// each new one only what is on screen is read again. A hidden tab asks for nothing, and when the network
// does not answer the pauses grow.

/**
 * @typedef {object} Pulse what everybody may know about the connection
 * @property {boolean} failing the last round did not work, so what is on screen is old
 * @property {number | null} readAt when the last round worked, as Date.now(). Of an old block it is the time
 *   of that block
 * @property {boolean} [old] there was an answer, but it was not a new one
 */
/**
 * @template T
 * @typedef {object} Part
 * @property {Element} element read only while this is on screen
 * @property {(now: number) => Promise<T>} read now: the clock of the chain in seconds
 * @property {(data: T) => void} paint called only when the data is different
 * @property {(error: unknown) => void} [fail] called when there was never any data to show
 */

/** Tells whether two answers are the same, without caring about their objects. @param {unknown} data */
export const print = (data) =>
  JSON.stringify(data, (_key, value) => (typeof value === 'bigint' ? `${value}n` : value));

/**
 * @param {object} options
 * @param {() => Promise<{ number: bigint, timestamp: bigint }>} options.getBlock
 * @param {(pulse: Pulse) => void} [options.onPulse]
 * @param {number} [options.every] milliseconds between two rounds
 * @param {number} [options.slowest] the longest pause after failures
 * @param {number} [options.oldest] milliseconds after which a block is no longer the present. A node that
 *   stopped following the network goes on answering, and looks as healthy as ever
 */
export function createLive({
  getBlock,
  onPulse = () => {},
  every = 8_000,
  slowest = 120_000,
  oldest = 300_000,
}) {
  /** @typedef {{ part: Part<any>, visible: boolean, readIn: number, print: string | null, version: number }} Entry */
  /** @type {Map<Element, Set<Entry>>} */
  const entries = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let round = 0;
  let failures = 0;
  let running = false;
  let again = false;
  /** @type {{ number: bigint, seconds: number, at: number } | null} */
  let block = null;
  /** @type {number | null} */
  let readAt = null;
  let old = false;

  /** The clock of the chain. It decides when a loan is due, not the clock of the visitor. */
  const now = () =>
    block
      ? block.seconds + Math.floor((performance.now() - block.at) / 1000)
      : Math.floor(Date.now() / 1000);

  /** @param {Entry} entry */
  const refresh = async (entry) => {
    entry.readIn = round;
    entry.version += 1;
    const { version, part } = entry;
    try {
      const data = await part.read(now());
      // The account may have changed while this was on its way.
      if (version !== entry.version) return;
      const next = print(data);
      if (next === entry.print) return;
      entry.print = next;
      part.paint(data);
    } catch (error) {
      if (version !== entry.version) return;
      entry.readIn = -1;
      if (entry.print === null) part.fail?.(error);
      throw error;
    }
  };

  const all = () => [...entries.values()].flatMap((set) => [...set]);

  async function tick() {
    clearTimeout(timer);
    if (document.hidden) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    again = false;
    try {
      const { number, timestamp } = await getBlock();
      const time = Number(timestamp) * 1000;
      // Two nodes behind one address are a few blocks apart. The past is something else, and what is on
      // screen is newer than that.
      const isBack = block !== null && number < block.number;
      if (isBack && now() * 1000 - time > oldest) {
        old = true;
        return;
      }
      const isNew = !isBack && number !== block?.number;
      if (!isBack) block = { number, seconds: Number(timestamp), at: performance.now() };
      old = Date.now() - time > oldest;
      if (isNew || failures > 0) round += 1;
      const due = all().filter((entry) => entry.visible && entry.readIn !== round);
      const results = await Promise.allSettled(due.map(refresh));
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
      failures = 0;
      readAt = old ? time : Date.now();
    } catch (error) {
      failures += 1;
      old = false;
      console.warn('The chain could not be read. Trying again soon.', error);
    } finally {
      running = false;
      onPulse({ failing: failures > 0 || old, readAt, old });
      const pause = Math.min(every * 2 ** failures, slowest);
      if (!document.hidden) timer = setTimeout(tick, again ? 0 : pause);
    }
  }

  const observer = new IntersectionObserver((seen) => {
    let news = false;
    for (const { target, isIntersecting } of seen) {
      for (const entry of entries.get(target) ?? []) {
        entry.visible = isIntersecting;
        if (isIntersecting && entry.readIn !== round) news = true;
      }
    }
    if (news) void tick();
  });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (!document.hidden) void tick();
  });

  return {
    now,

    /** The same moment on the clock of the visitor, for a countdown. @param {number} seconds */
    toLocal: (seconds) => Date.now() + (seconds - now()) * 1000,

    /**
     * Reads now, and again after each block while the element is on screen.
     *
     * @template T
     * @param {Part<T>} part
     * @returns {{ refresh: () => void }} refresh: when the question itself changed, for example the account
     */
    show(part) {
      /** @type {Entry} */
      const entry = { part, visible: true, readIn: -1, print: null, version: 0 };
      const set = entries.get(part.element) ?? new Set();
      entries.set(part.element, set.add(entry));
      observer.observe(part.element);
      void tick();
      return {
        refresh() {
          entry.version += 1;
          entry.readIn = -1;
          entry.visible = true;
          entry.print = null;
          void tick();
        },
      };
    },

    /** After a transaction: everything is old now, also what is not on screen. */
    refresh() {
      for (const entry of all()) entry.readIn = -1;
      void tick();
    },
  };
}
/** @typedef {ReturnType<typeof createLive>} Live */
