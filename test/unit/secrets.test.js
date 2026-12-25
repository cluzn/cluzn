// The secrets here are put together while the test runs, so that this file does not look like one itself.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findSecrets, isSecretFile, secretValues } from '../../scripts/secrets.js';

const HEX = '3f'.repeat(32);

describe('the check for secrets', () => {
  it('knows every form that Cluzn uses', () => {
    const body = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj';
    for (const text of [
      `OPERATOR_PRIVATE_KEY=0x${HEX}`,
      `const FIELD_KEY = '${HEX}'`,
      `"sessionSecret": "${HEX}"`,
      ['postgres', `://cluzn_app:${'Ab12'.repeat(4)}@ep-x.neon.tech/db`].join(''),
      ['npg', 'a1B2c3D4e5F6'].join('_'),
      `${['-----BEGIN', 'PRIVATE KEY-----'].join(' ')}\n${body}`,
      ['ghp', 'a1'.repeat(18)].join('_'),
      ['rpa', 'A1'.repeat(16)].join('_'),
      `mnemonic = "${'apple '.repeat(11)}apple"`,
    ]) {
      expect(findSecrets(text), text.slice(0, 20)).toHaveLength(1);
    }
  });

  it('leaves hashes, addresses and examples alone', () => {
    for (const text of [
      `const HASH = '0x${HEX}'`,
      `SESSION_SECRET=`,
      'DATABASE_URL=postgres://cluzn_app:PASSWORD@host/db',
      'postgres://cluzn_app:${password}@host/db',
      `transaction 0x${HEX} was sent`,
    ]) {
      expect(findSecrets(text), text).toEqual([]);
    }
  });

  it('finds the values of .env in any form, and names only their name', () => {
    const own = secretValues(
      {
        COMPUTE_API_KEY: 'plain words here',
        DATABASE_URL: 'postgres://a:pass%20word-123@h/d',
        VITE_SITE_URL: 'https://cluzn.example',
        RPC_URL_FALLBACK: 'https://rpc.example',
        SESSION_SECRET: 'text of the example',
        FIELD_KEY: 'short',
      },
      'SESSION_SECRET=text of the example',
    );
    expect(Object.keys(own)).toEqual([
      'COMPUTE_API_KEY',
      'DATABASE_URL',
      'DATABASE_URL (password)',
    ]);
    expect(findSecrets('x plain words here x', own)).toEqual(['the value of COMPUTE_API_KEY']);
    expect(findSecrets('pass%20word-123', own)).toEqual(['the value of DATABASE_URL (password)']);
  });

  it('knows files that only hold secrets', () => {
    for (const name of ['.env', '.env.local', 'a/.env', 'id_ed25519', 'x/server.pem']) {
      expect(isSecretFile(name), name).toBe(true);
    }
    for (const name of ['.env.example', 'server/env.js', 'docs/keys.md']) {
      expect(isSecretFile(name), name).toBe(false);
    }
  });
});

describe('a commit', () => {
  /** @type {string[]} */
  const places = [];
  afterEach(() => {
    for (const place of places.splice(0)) rmSync(place, { recursive: true, force: true });
  });

  it('with a key in it is stopped, and the key is not printed', { timeout: 30_000 }, () => {
    const cwd = mkdtempSync(join(tmpdir(), 'cluzn-hook-'));
    places.push(cwd);
    const git = (/** @type {string[]} */ ...args) =>
      spawnSync('git', args, { cwd, encoding: 'utf8' });
    git('init', '-q');
    mkdirSync(join(cwd, 'scripts'));
    writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
    copyFileSync('.env.example', join(cwd, '.env.example'));
    const run = () =>
      spawnSync(process.execPath, [join(process.cwd(), 'scripts/check-secrets.js')], {
        cwd,
        encoding: 'utf8',
      });
    writeFileSync(join(cwd, 'fine.js'), 'export const a = 1;\n');
    git('add', 'fine.js');
    expect(run()).toMatchObject({ status: 0 });
    writeFileSync(join(cwd, 'bad.js'), `const PRIVATE_KEY = '0x${HEX}';\n`);
    git('add', 'bad.js');
    const { status, stderr } = run();
    expect(status).toBe(1);
    expect(stderr).toContain('bad.js: a 32 byte key');
    expect(stderr).not.toContain(HEX);
    git('rm', '-q', '--cached', 'bad.js');
    writeFileSync(join(cwd, '.env'), 'A=1\n');
    git('add', '-f', '.env');
    expect(run().stderr).toContain('.env: a file for secrets');
  });
});
