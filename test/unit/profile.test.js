import { describe, expect, it, vi } from 'vitest';
import { createProfileReader, isPublic, toUrl } from '../../server/profile.js';

const GOOD = '93.184.216.34';

/**
 * A reader whose internet is a list of answers by address.
 *
 * @param {Record<string, { status?: number, location?: string, body?: string | (() => AsyncGenerator<Uint8Array>), length?: string }>} answers
 * @param {Record<string, string[]>} [names] where a name leads. Everything else leads to a public address.
 */
function world(answers, names = {}) {
  const connect = vi.fn(async (/** @type {{ url: URL, address: string }} */ { url }) => {
    const { status = 200, location, body = '{}', length } = answers[url.href] ?? { status: 404 };
    const text = async function* () {
      yield Buffer.from(typeof body === 'string' ? body : '');
    };
    return {
      status,
      headers: { location, 'content-length': length },
      body: typeof body === 'string' ? text() : body(),
    };
  });
  const resolve = vi.fn(async (/** @type {string} */ host) => names[host] ?? [GOOD]);
  return { connect, resolve, read: createProfileReader({ connect, resolve, timeout: 200 }) };
}

describe('addresses', () => {
  it.each([
    '127.0.0.1',
    '127.8.8.8',
    '0.0.0.0',
    '10.0.0.5',
    '100.64.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.0.8',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '::127.0.0.1',
    '64:ff9b::7f00:1',
    '64:ff9b::a9fe:a9fe',
    '2002:7f00:1::',
    '2001:0:7f00:1::',
    '2001:db8::1',
    'fe80::1',
    'fc00::1',
    'fd00:ec2::254',
    'ff02::1',
    'localhost',
    '',
  ])('%s is not public', (address) => expect(isPublic(address)).toBe(false));

  it.each([GOOD, '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111'])(
    '%s is public',
    (address) => expect(isPublic(address)).toBe(true),
  );
});

describe('what an owner may link to', () => {
  it.each([
    'http://example.com/a.json',
    'file:///etc/passwd',
    'ftp://example.com/',
    'data:application/json,{}',
    'https://user:pass@example.com/',
    'https://example.com:8443/',
    'gopher://example.com',
    'ipfs://../../admin',
    'ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/../../../admin',
    'not an address',
  ])('refuses %s', (uri) => expect(toUrl(uri)).toBeNull());

  it('opens https as it is and IPFS through the one gateway', () => {
    expect(toUrl('https://example.com/a.json?b=1')?.href).toBe('https://example.com/a.json?b=1');
    const cid = 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG';
    const at = `https://ipfs.filebase.io/ipfs/${cid}/agent.json`;
    expect(toUrl(`ipfs://${cid}/agent.json`)?.href).toBe(at);
    expect(toUrl(`ipfs://ipfs/${cid}/agent.json`)?.href).toBe(at);
  });
});

describe('reading what an owner wrote', () => {
  it('never connects to a private address, however it is written', async () => {
    const { read, connect } = world(
      {},
      {
        'inside.example': ['10.0.0.5'],
        'metadata.example': ['169.254.169.254'],
        'six.example': ['fd00:ec2::254'],
        // One honest address does not make up for the other.
        'both.example': [GOOD, '127.0.0.1'],
        'none.example': [],
      },
    );
    const uris = [
      'https://127.0.0.1/',
      'https://169.254.169.254/latest/meta-data/',
      // The same address as one number, in hex, in octal and shortened.
      'https://2130706433/',
      'https://0x7f000001/',
      'https://0177.0.0.1/',
      'https://127.1/',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://[::ffff:a9fe:a9fe]/',
      'https://[64:ff9b::a9fe:a9fe]/',
      'https://[fe80::1]/',
      'https://inside.example/',
      'https://metadata.example/',
      'https://six.example/',
      'https://both.example/',
      'https://none.example/',
    ];
    for (const uri of uris) expect(await read(uri), uri).toEqual({ state: 'refused' });
    expect(connect).not.toHaveBeenCalled();
  });

  it('connects to the address that was checked, and looks a name up only once', async () => {
    const { read, connect, resolve } = world({ 'https://a.example/': { body: '{}' } });
    // The second answer would lead inside.
    resolve.mockResolvedValueOnce([GOOD]).mockResolvedValue(['127.0.0.1']);
    expect(await read('https://a.example/')).toMatchObject({ state: 'read' });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(connect.mock.calls[0][0].address).toBe(GOOD);
  });

  it('checks every step of a redirect, and gives up after three', async () => {
    const { read, connect } = world(
      {
        'https://a.example/inside': { status: 302, location: 'https://169.254.169.254/latest' },
        'https://a.example/name': { status: 301, location: 'https://inside.example/' },
        'https://a.example/http': { status: 307, location: 'http://b.example/' },
        'https://a.example/file': { status: 302, location: 'file:///etc/passwd' },
        'https://a.example/loop': { status: 302, location: '/loop' },
        'https://a.example/good': { status: 302, location: 'https://b.example/x' },
        'https://b.example/x': { body: '{"description":"Moved"}' },
      },
      { 'inside.example': ['192.168.0.1'] },
    );
    for (const path of ['inside', 'name', 'http', 'file']) {
      connect.mockClear();
      expect(await read(`https://a.example/${path}`), path).toEqual({ state: 'refused' });
      expect(connect).toHaveBeenCalledTimes(1);
    }
    connect.mockClear();
    expect(await read('https://a.example/loop')).toEqual({ state: 'refused' });
    expect(connect).toHaveBeenCalledTimes(4);
    expect(await read('https://a.example/good')).toMatchObject({ description: 'Moved' });
  });

  it('stops at 100 KB and after its time', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let sent = 0;
    const { read } = world({
      'https://a.example/endless': {
        body: async function* () {
          for (;;) {
            sent += 1;
            yield Buffer.alloc(10 * 1024, 32);
          }
        },
      },
      'https://a.example/says-so': { length: '102401' },
      'https://a.example/silent': {
        body: async function* () {
          yield Buffer.from('{');
          await new Promise(() => {});
        },
      },
      'https://a.example/text': { body: 'hello' },
      'https://a.example/list': { body: 'null' },
    });
    for (const path of ['endless', 'says-so', 'silent', 'text', 'list', 'missing']) {
      expect(await read(`https://a.example/${path}`), path).toEqual({ state: 'unreadable' });
    }
    expect(sent).toBeLessThanOrEqual(12);
    vi.restoreAllMocks();
  });

  it('gives back plain text and a web address, nothing else', async () => {
    const { read } = world({
      'https://a.example/': {
        body: JSON.stringify({
          description: `<img src=x onerror=alert(1)>\n\u202Eevil\u0000 ${'x'.repeat(700)}`,
          external_url: 'javascript:alert(1)',
          image: 'https://tracker.example/pixel.gif',
        }),
      },
      'https://b.example/': { body: '{"description":7,"website":"https://b.example/about"}' },
    });
    const first = /** @type {any} */ (await read('https://a.example/'));
    expect(Object.keys(first).sort()).toEqual(['description', 'state', 'website']);
    expect(first.description).toMatch(/^<img src=x onerror=alert\(1\)> evil x+…$/);
    expect([...first.description]).toHaveLength(601);
    expect(first.website).toBeNull();
    expect(await read('https://b.example/')).toEqual({
      state: 'read',
      description: null,
      website: 'https://b.example/about',
    });
    expect(await read('')).toBeNull();
  });
});
