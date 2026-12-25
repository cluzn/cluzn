// The settings of a machine: which image, which key, and the hash that stands on the chain.
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { keccak256, stringToBytes } from 'viem';
import { describe, expect, it } from 'vitest';
import { GPU_MODELS, findModel } from '../../src/config/gpus.js';
import { isConnection, sshCommand } from '../../src/domain/connection.js';
import {
  IMAGES,
  SALT,
  checkImage,
  checkSshKey,
  hashSpec,
  looksPrivate,
  newSalt,
} from '../../src/domain/spec.js';

/** The parts of a public key, the way OpenSSH packs them. @param {string} type @param {...Buffer} parts */
function packKey(type, ...parts) {
  const all = [Buffer.from(type), ...parts].flatMap((part) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(part.length);
    return [length, part];
  });
  return `${type} ${Buffer.concat(all).toString('base64')}`;
}
/** Made for this test, right now. */
const makeEd25519 = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = Buffer.from(String(publicKey.export({ format: 'jwk' }).x), 'base64url');
  return { open: packKey('ssh-ed25519', raw), privateKey };
};
/** @param {number} bits */
const makeRsa = (bits) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: bits });
  const { e, n } = publicKey.export({ format: 'jwk' });
  const number = Buffer.concat([Buffer.from([0]), Buffer.from(String(n), 'base64url')]);
  return { open: packKey('ssh-rsa', Buffer.from(String(e), 'base64url'), number), privateKey };
};

describe('a public key', () => {
  it('is taken in every current type, without its comment', () => {
    const { open } = makeEd25519();
    expect(checkSshKey(`${open} alice@laptop\n`)).toEqual({ ok: true, value: open });
    const rsa = makeRsa(2048).open;
    expect(checkSshKey(rsa)).toEqual({ ok: true, value: rsa });
  });

  it('is refused when it is short, old, cut off, or of another type than it says', () => {
    const { open } = makeEd25519();
    const [, body] = open.split(' ');
    for (const text of [
      '',
      'hello',
      makeRsa(1024).open,
      `ssh-rsa ${body}`,
      open.slice(0, -8),
      `ssh-ed25519 ${body.slice(0, 20)}!!`,
      `${open}\n${open}`,
      `command="rm -rf /" ${open}`,
      packKey('ssh-ed25519', Buffer.alloc(31)),
      packKey('ssh-dss', Buffer.alloc(20)),
    ]) {
      expect(checkSshKey(text), text.slice(0, 40)).toMatchObject({ ok: false });
    }
  });
});

describe('a private key', () => {
  const { privateKey } = makeEd25519();
  const pem = String(privateKey.export({ type: 'pkcs8', format: 'pem' }));
  const rsa = String(makeRsa(2048).privateKey.export({ type: 'pkcs1', format: 'pem' }));
  const words = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

  it('is recognised in every shape', () => {
    for (const text of [
      pem,
      rsa,
      `  ${pem.replaceAll('\n', ' ')}`,
      // The inside of a file of OpenSSH, without the first line
      Buffer.from('openssh-key-v1\0none').toString('base64'),
      'PuTTY-User-Key-File-3: ssh-ed25519',
      'Private-Lines: 1',
      `0x${'1f'.repeat(32)}`,
      '1f'.repeat(32),
      words,
    ]) {
      expect(looksPrivate(text), text.slice(0, 30)).toBe(true);
      expect(checkSshKey(text)).toMatchObject({ ok: false, reason: 'private' });
    }
  });

  it('never comes back in the answer', () => {
    expect(JSON.stringify(checkSshKey(pem))).not.toContain(pem.split('\n')[1]);
  });

  it('is not seen in a public key', () => {
    for (let i = 0; i < 20; i += 1) expect(looksPrivate(makeEd25519().open)).toBe(false);
  });
});

describe('an image', () => {
  it('is a public name', () => {
    for (const { image } of Object.values(IMAGES))
      expect(checkImage(image)).toMatchObject({ ok: true });
    for (const name of ['ubuntu', 'ghcr.io/owner/name:1.2', `a/b@sha256:${'0'.repeat(64)}`]) {
      expect(checkImage(` ${name} `)).toEqual({ ok: true, value: name });
    }
  });
  it('is nothing that a shell or a browser could read as more', () => {
    for (const name of [
      '',
      'https://hub.docker.com/r/x',
      'a b',
      'a;reboot',
      '$(id)',
      '../x',
      'UPPER/case',
      'localhost:5000/x',
      'user:pass@host/x',
      `a/${'b'.repeat(260)}`,
    ]) {
      expect(checkImage(name), name).toMatchObject({ ok: false });
    }
  });
});

describe('the hash', () => {
  const spec = { image: 'ubuntu', sshKey: 'ssh-ed25519 AAAA', salt: 'ab'.repeat(16) };
  it('is keccak256 of the sorted JSON, and changes with every part', () => {
    const text = `{"image":"ubuntu","salt":"${spec.salt}","sshKey":"ssh-ed25519 AAAA","version":1}`;
    expect(hashSpec(spec)).toBe(keccak256(stringToBytes(text)));
    const { salt, sshKey, image } = spec;
    expect(hashSpec({ salt, sshKey, image })).toBe(hashSpec(spec));
    const others = [{ image: 'debian' }, { sshKey: 'ssh-ed25519 AAAB' }, { salt: 'ac'.repeat(16) }];
    for (const other of others) expect(hashSpec({ ...spec, ...other })).not.toBe(hashSpec(spec));
  });
  it('is the same in a plain Node process, as on the server', () => {
    const code = `import { hashSpec } from './src/domain/spec.js'; console.log(hashSpec(${JSON.stringify(spec)}))`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', code]);
    expect(out.toString().trim()).toBe(hashSpec(spec));
  });
  it('has a salt that nobody can guess', () => {
    expect(newSalt()).toMatch(SALT);
    expect(newSalt()).not.toBe(newSalt());
  });
});

describe('a connection', () => {
  it('becomes one command', () => {
    const connection = { host: '203.0.113.7', port: 22022, user: 'root' };
    expect(isConnection(connection)).toBe(true);
    expect(sshCommand(connection)).toBe('ssh -p 22022 root@203.0.113.7');
    expect(isConnection({ ...connection, host: 'ssh5.vast.ai' })).toBe(true);
  });
  it('can never be more than an address', () => {
    const good = { host: '203.0.113.7', port: 22, user: 'root' };
    for (const bad of [
      null,
      {},
      { ...good, host: '10.0.0.4' },
      { ...good, host: '192.168.1.4' },
      { ...good, host: '127.0.0.1' },
      { ...good, host: '169.254.169.254' },
      { ...good, host: 'localhost' },
      { ...good, host: 'a.internal' },
      { ...good, host: '-oProxyCommand=x' },
      { ...good, host: 'a.com; reboot' },
      { ...good, host: '0x7f.1' },
      { ...good, port: 0 },
      { ...good, port: '22' },
      { ...good, port: 70_000 },
      { ...good, user: '-l' },
      { ...good, user: 'a b' },
      { ...good, user: '$(id)' },
    ]) {
      expect(isConnection(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('the models', () => {
  it('have names that fit into the contract, once each', () => {
    const names = GPU_MODELS.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(32);
    expect(findModel('A card that nobody made')).toBeFalsy();
  });
});
