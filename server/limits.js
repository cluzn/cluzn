// How often one visitor may ask. The counters are in the database, because every server instance has to
// see the same ones.
import { HttpError } from './errors.js';
import { countRequest, forgetOldWindows } from './repo/limits.js';

/**
 * `perUser` counts for a signed-in user on top of the limit for the connection.
 * `open` answers when the counter cannot be reached: reading public data is no danger, signing in,
 * asking the AI and writing are.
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
});

/** One request in this many also clears away old counters. */
const CLEAN_EVERY = 500;
/** After a failure, reads do not wait for the counter again for this long. */
const REST = 10_000;

/** @param {{ sql: import('./db.js').Sql, random?: () => number, clock?: () => number }} options */
export function createLimiter({ sql, random = Math.random, clock = Date.now }) {
  let restUntil = 0;
  /**
   * @param {keyof typeof LIMITS} kind
   * @param {{ ipHash?: string, userId?: string }} visitor
   */
  return async function limit(kind, { ipHash, userId }) {
    const { seconds, perIp, perUser, open } = LIMITS[kind];
    if (open && clock() < restUntil) return;
    const asked = [];
    if (ipHash) asked.push({ bucket: `${kind}:ip:${ipHash}`, most: perIp });
    if (userId) asked.push({ bucket: `${kind}:user:${userId}`, most: perUser });
    try {
      await Promise.all(
        asked.map(async ({ bucket, most }) => {
          const { count, wait } = await countRequest(sql, bucket, seconds);
          if (count <= most) return;
          throw new HttpError(
            429,
            'too_many_requests',
            seconds > 3_600
              ? `These were all ${most} questions for today. The next ones are possible after midnight UTC.`
              : `Too many requests. Try again in ${wait} s.`,
            {
              'retry-after': String(wait),
            },
          );
        }),
      );
      if (random() < 1 / CLEAN_EVERY) await forgetOldWindows(sql);
    } catch (error) {
      const refused = error instanceof HttpError && error.status === 429;
      if (refused || !open) throw error;
      restUntil = clock() + REST;
      console.warn('A request was not counted, because the counter did not answer.');
    }
  };
}
