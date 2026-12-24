// Brings the database up to date: runs each file in db/migrations once, in order, all or nothing.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@neondatabase/serverless';
import { withoutSecrets } from '../server/db.js';
import { migrationShape, readEnv, reportEnv } from '../server/env.js';

const FOLDER = join(import.meta.dirname, 'migrations');
/** Any fixed number. Whoever holds this lock is the only one who migrates. */
const LOCK = 4_663_046;

/** @param {string} folder */
export function readMigrations(folder) {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => {
      // Git may write other line endings on Windows. That is not a change.
      const text = readFileSync(join(folder, name), 'utf8').replaceAll('\r\n', '\n');
      return { name, text, sha256: createHash('sha256').update(text).digest('hex') };
    });
}

/**
 * @param {{ name: string, sha256: string }[]} files in order
 * @param {{ name: string, sha256: string }[]} done in the order they ran
 * @returns {number} how many of the files have run
 */
export function checkHistory(files, done) {
  for (const [i, { name, sha256 }] of done.entries()) {
    const file = files.find((item) => item.name === name);
    if (!file) throw new Error(`${name} has run on this database, but the file is gone.`);
    if (file.sha256 !== sha256) {
      throw new Error(`${name} was changed after it had run. Undo that and write a new migration.`);
    }
    if (files[i].name !== name) {
      throw new Error(`${files[i].name} comes before ${name}, which has already run. Rename it.`);
    }
  }
  return done.length;
}

/**
 * @param {string} url of the owner, without a pooler
 * @param {string} [folder]
 * @returns {Promise<string[]>} the names of the files that ran now
 */
export async function migrate(url, folder = FOLDER) {
  const files = readMigrations(folder);
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 15_000 });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      sha256 text NOT NULL,
      ran_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query('SELECT name, sha256 FROM schema_migrations ORDER BY name');
    const open = files.slice(checkHistory(files, rows));
    for (const { name, text, sha256 } of open) {
      try {
        await client.query(text);
      } catch (error) {
        throw new Error(`${name}: ${withoutSecrets(error).message}`);
      }
      await client.query('INSERT INTO schema_migrations (name, sha256) VALUES ($1, $2)', [
        name,
        sha256,
      ]);
    }
    await client.query('COMMIT');
    return open.map(({ name }) => name);
  } finally {
    // Without a COMMIT the server takes everything back when the connection ends.
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const env = readEnv(migrationShape);
  if (!reportEnv('Migrations', env) || !env.values.DATABASE_URL_OWNER) process.exitCode = 1;
  else {
    try {
      const ran = await migrate(env.values.DATABASE_URL_OWNER);
      for (const name of ran) console.log(`${name} done`);
      if (ran.length === 0) console.log('The database is up to date.');
    } catch (error) {
      console.error(`Nothing was changed. ${withoutSecrets(error).message}`);
      process.exitCode = 1;
    }
  }
}
