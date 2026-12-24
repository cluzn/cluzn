// The only door to the database. Single statements go over HTTP, transactions over a WebSocket.
import { Client, neon } from '@neondatabase/serverless';
import { HttpError } from './errors.js';

/** A sleeping database needs a moment to wake up, so this is not shorter. */
const TIMEOUT = 8_000;

/** SQLSTATE classes that say the database could not be used at all: connection, login, resources, shutdown. */
const OUT_OF_REACH = /^(08|28|53|57P)/;

/** @typedef {{ strings: readonly string[], values: unknown[] }} Part */
class SqlPart {
  /** @param {readonly string[]} strings @param {unknown[]} values */
  constructor(strings, values) {
    this.strings = strings;
    this.values = values;
  }
}

/**
 * A piece of a statement that can be put into another one. Values stay parameters in here too.
 *
 * @param {TemplateStringsArray} strings
 * @param {...unknown} values
 */
export const part = (strings, ...values) => new SqlPart(strings, values);

/**
 * Every value becomes a numbered parameter. There is no way to paste text into a statement.
 *
 * @param {Part} statement
 * @returns {{ text: string, params: unknown[] }}
 */
export function compile({ strings, values }) {
  /** @type {unknown[]} */
  const params = [];
  /** @param {Part} piece @returns {string} */
  const write = (piece) =>
    piece.strings.reduce((text, next, i) => {
      const value = piece.values[i - 1];
      if (value instanceof SqlPart) return text + write(value) + next;
      params.push(value);
      return `${text}$${params.length}${next}`;
    });
  return { text: write({ strings, values }), params };
}

/** A copy of the error that is safe to log: the driver sometimes quotes the address with its password.
 * @param {unknown} error */
export function withoutSecrets(error) {
  const { message, code, constraint } = /** @type {any} */ (error) ?? {};
  // A failed WebSocket reports an event without any text.
  const text = String(message || 'The connection to the database failed.')
    .replace(/postgres(ql)?:\/\/\S+/gi, '[address]')
    .replace(/\bnpg_\w+/g, '[password]');
  return Object.assign(new Error(text), { name: 'DatabaseError', code, constraint });
}

/** @param {unknown} error @returns {Error} */
function explain(error) {
  if (error instanceof HttpError) return error;
  const safe = withoutSecrets(error);
  // An error without a code never came from Postgres: no network, no answer in time, or asleep.
  if (safe.code && !OUT_OF_REACH.test(safe.code)) return safe;
  console.warn(`The database could not be used: ${safe.message}`);
  return new HttpError(
    503,
    'database_unavailable',
    'The database is waking up or cannot be reached. Try again in a few seconds.',
    { 'retry-after': '5' },
  );
}

/** @typedef {(strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>} Sql */
/** @typedef {{ sql: Sql, tx: <T>(work: (sql: Sql) => Promise<T>) => Promise<T> }} Db */

/** @param {string} url @returns {Db} */
export function createDb(url) {
  const http = neon(url);
  return {
    async sql(strings, ...values) {
      const { text, params } = compile({ strings, values });
      try {
        const signal = AbortSignal.timeout(TIMEOUT);
        return await http.query(text, params, { fetchOptions: { signal } });
      } catch (error) {
        throw explain(error);
      }
    },

    /** All or nothing. Errors of the work itself pass through unchanged. */
    async tx(work) {
      const client = new Client({
        connectionString: url,
        connectionTimeoutMillis: TIMEOUT,
        query_timeout: TIMEOUT,
      });
      // A connection that breaks between two statements would otherwise end the whole process.
      client.on('error', (error) => console.warn(withoutSecrets(error).message));
      /** @param {string} text @param {unknown[]} [params] */
      const run = async (text, params) => {
        try {
          return (await client.query(text, params)).rows;
        } catch (error) {
          throw explain(error);
        }
      };
      try {
        await client.connect().catch((error) => {
          throw explain(error);
        });
        await run('BEGIN');
        const result = await work((strings, ...values) => {
          const { text, params } = compile({ strings, values });
          return run(text, params);
        });
        await run('COMMIT');
        return result;
      } finally {
        // Without a COMMIT the server takes everything back when the connection ends.
        await client.end().catch((error) => console.warn(withoutSecrets(error).message));
      }
    },
  };
}
