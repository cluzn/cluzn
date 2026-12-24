// Gives a test file a database of its own on the Neon branch in .env, and takes it away again.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Client } from '@neondatabase/serverless';

if (existsSync('.env')) process.loadEnvFile('.env');
/** The owner of the branch. Without it these tests are skipped. */
export const OWNER = process.env.DATABASE_URL_OWNER?.trim() ?? '';

const PREFIX = 'cluzn_test_';
const HOUR = 3_600_000;

/** @param {string} url @param {string} name */
const at = (url, name) => Object.assign(new URL(url), { pathname: `/${name}` }).href;

/** @param {string} url */
export async function connect(url) {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 15_000 });
  // The database is dropped at the end, also under a connection that is still closing.
  client.on('error', () => {});
  await client.connect();
  return client;
}

/** Runs that were cut off leave theirs behind. @param {Client} admin */
async function sweep(admin) {
  const { rows: databases } = await admin.query(
    `SELECT datname AS name FROM pg_database WHERE datname LIKE 'cluzn\\_test\\_%'`,
  );
  const { rows: roles } = await admin.query(
    `SELECT rolname AS name FROM pg_roles WHERE rolname LIKE 'cluzn\\_test\\_%'`,
  );
  const old = (/** @type {{ name: string }} */ { name }) =>
    Date.now() - Number.parseInt(name.slice(PREFIX.length).split('_')[0], 36) > HOUR;
  for (const { name } of databases.filter(old)) {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  }
  for (const { name } of roles.filter(old)) await admin.query(`DROP ROLE IF EXISTS "${name}"`);
}

export async function createTestDatabase() {
  const name = `${PREFIX}${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(32).toString('hex');
  const admin = await connect(OWNER);
  await sweep(admin);
  await admin.query(`CREATE DATABASE "${name}"`);

  return {
    ownerUrl: at(OWNER, name),
    /** Signs in as someone with exactly the rights of cluzn_app. Its own password is not known here. */
    async appUrl() {
      await admin.query(`CREATE ROLE "${name}" LOGIN PASSWORD '${password}' IN ROLE cluzn_app`);
      const url = new URL(at(OWNER, name));
      url.username = name;
      url.password = password;
      return url.href;
    },
    async remove() {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.query(`DROP ROLE IF EXISTS "${name}"`);
      await admin.end();
    },
  };
}
