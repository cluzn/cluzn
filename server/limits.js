// How often one visitor may ask. The counters are in the database, because every server instance has to
// see the same ones.
import { HttpError } from './errors.js';
import { countRequest, forgetOldWindows } from './repo/limits.js';

/**
 * `perUser` counts for a signed-in user on top of the limit for the connection.
 * `open` also answers while the database does not. Then each server counts for itself, so that a sleeping
 * database never means that there is no limit. Signing in, asking the AI and writing have to wait.
 */
export const LIMITS = Object.freeze({
  read: { seconds: 60, perIp: 120, perUser: 240, open: true },
  // Makes our server ask another one, so nobody may do it as often as reading.
  outside: { seconds: 60, perIp: 20, perUser: 20, open: false },
  auth: { seconds: 600, perIp: 30, perUser: 30, open: false },
  ai: { seconds: 60, perIp: 6, perUser: 10, open: false },
  /** Questions a day: without signing in, and signed in. */
  aiDay: { seconds: 86_400, perIp: 5, perUser: 50, open: false },
  write: { seconds: 60, perIp: 30, perUser: 30, open: false },
  /** Calls of the seven functions from outside: without a key for each connection, with one for the key. */
  tools: { seconds: 3_600, perIp: 60, perUser: 60, perKey: 1_000, open: true },
});

/** @param {keyof typeof LIMITS} kind @param {number} most @param {number} wait seconds @param {boolean} hasKey */
function refusal(kind, most, wait, hasKey) {
  if (kind === 'aiDay') {
    return `These were all ${most} questions for today. The next ones are possible after midnight UTC.`;
  }
  if (kind === 'tools') {
    const minutes = Math.ceil(wait / 60);
    return `These were all ${most.toLocaleString('en-US')} calls for this hour. The next ones are possible in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.${hasKey ? '' : ` With a free API key from /app/keys you have ${LIMITS.tools.perKey.toLocaleString('en-US')} an hour.`}`;
  }
  return `Too many requests. Try again in ${wait} s.`;
}

/** One request in this many also clears away old counters. */
const CLEAN_EVERY = 500;
/** After a failure, reads do not wait for the counter again for this long. */
const REST = 10_000;

/** More visitors than this are not told apart while the database is away. */
const MOST_BUCKETS = 10_000;

/** The same windows as in the database, in the memory of this server. @param {() => number} clock */
function createSpareCounter(clock) {
  /** @type {Map<string, { count: number, until: number }>} */
  const windows = new Map();
  return (/** @type {string} */ bucket, /** @type {number} */ seconds) => {
    const now = clock();
    let window = windows.get(bucket);
    if (!window || window.until <= now) {
      windows.delete(bucket);
      // The oldest goes first, so that a flood of addresses cannot fill the memory.
      if (windows.size >= MOST_BUCKETS) windows.delete(windows.keys().next().value ?? '');
      const length = seconds * 1000;
      window = { count: 0, until: (Math.floor(now / length) + 1) * length };
      windows.set(bucket, window);
    }
    window.count += 1;
    return { count: window.count, wait: Math.ceil((window.until - now) / 1000) };
  };
}

/** @param {{ sql: import('./db.js').Sql, random?: () => number, clock?: () => number }} options */
export function createLimiter({ sql, random = Math.random, clock = Date.now }) {
  let restUntil = 0;
  const countHere = createSpareCounter(clock);
  /**
   * @param {keyof typeof LIMITS} kind
   * @param {{ ipHash?: string, userId?: string, keyId?: string }} visitor
   */
  return async function limit(kind, { ipHash, userId, keyId }) {
    const { seconds, perIp, perUser, open } = LIMITS[kind];
    const asked = [];
    if (ipHash) asked.push({ bucket: `${kind}:ip:${ipHash}`, most: perIp });
    if (userId) asked.push({ bucket: `${kind}:user:${userId}`, most: perUser });
    if (keyId) asked.push({ bucket: `${kind}:key:${keyId}`, most: LIMITS.tools.perKey });
    /** @param {number} most @param {{ count: number, wait: number }} window */
    const judge = (most, { count, wait }) => {
      if (count <= most) return;
      throw new HttpError(
        429,
        'too_many_requests',
        refusal(kind, most, wait, keyId !== undefined),
        { 'retry-after': String(wait) },
      );
    };
    const judgeHere = () => {
      for (const { bucket, most } of asked) judge(most, countHere(bucket, seconds));
    };
    if (open && clock() < restUntil) {
      judgeHere();
      return;
    }
    try {
      await Promise.all(
        asked.map(async ({ bucket, most }) =>
          judge(most, await countRequest(sql, bucket, seconds)),
        ),
      );
      if (random() < 1 / CLEAN_EVERY) await forgetOldWindows(sql);
    } catch (error) {
      const refused = error instanceof HttpError && error.status === 429;
      if (refused || !open) throw error;
      restUntil = clock() + REST;
      console.warn('The counter did not answer. This server counts for itself for a moment.');
      judgeHere();
    }
  };
}
