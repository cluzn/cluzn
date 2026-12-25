// What is sent to Runpod and Vast, and how their answers are read. Nothing here reaches them.
import { robinhood, robinhoodTestnet } from 'viem/chains';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readEnv, workerShape } from '../../server/env.js';
import { createNames, toUnits } from '../../worker/compute/provider.js';
import { createRunpod } from '../../worker/compute/runpod.js';
import { createSigner } from '../../worker/compute/signer.js';
import { chooseProvider, describeSigning, startCompute } from '../../worker/compute/start.js';
import { createVast } from '../../worker/compute/vast.js';
import { startParts } from '../../worker/parts.js';

const KEY = 'a-key-that-must-not-be-shown';
const ORDER = { jobId: 5n, gpuName: 'RTX 4090', image: 'ubuntu', sshKey: 'ssh-ed25519 AAAA' };

/** @param {(method: string, path: string, body: any) => unknown} answer a number is a status */
function server(answer) {
  /** @type {{ method: string, path: string, body: any }[]} */
  const calls = [];
  const fetcher = /** @type {any} */ (
    vi.fn(async (/** @type {string} */ url, /** @type {any} */ { method, body, headers }) => {
      expect(headers.authorization).toBe(`Bearer ${KEY}`);
      const { pathname, search } = new URL(url);
      const call = { method, path: pathname + search, body: body && JSON.parse(body) };
      calls.push(call);
      const result = answer(method, call.path, call.body);
      if (typeof result === 'number') {
        return new Response(result === 204 ? null : 'no', { status: result });
      }
      return Response.json(result);
    })
  );
  return { calls, fetcher };
}
beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

describe('names and prices', () => {
  it('belong to one chain', () => {
    const names = createNames(4663);
    expect(names.read(names.of(12n))).toBe(12n);
    for (const name of [
      createNames(46630).of(12n),
      'my own pod',
      'cluzn-4663-job-',
      'cluzn-4663-job-1x',
      null,
    ]) {
      expect(names.read(name)).toBeNull();
    }
  });
  it('become base units without an error of floats', () => {
    expect([0.34, 1.1, 2, 0.123456789].map(toUnits)).toEqual([
      340_000n,
      1_100_000n,
      2_000_000n,
      123_457n,
    ]);
    for (const bad of [0, -1, NaN, '1', undefined, 1e9]) expect(toUnits(bad)).toBeNull();
  });
});

describe('Runpod', () => {
  const none = { pods: [], pagination: { hasNextPage: false } };
  const make = (/** @type {any} */ answer) => {
    const { calls, fetcher } = server(answer);
    return { calls, runpod: createRunpod({ key: KEY, chainId: 4663, fetcher, now: () => 0 }) };
  };

  it('rents one machine with an end, and passes the key only as a value', async () => {
    const { calls, runpod } = make((/** @type {string} */ method) =>
      method === 'GET' ? none : { id: 'abc', status: 'PROVISIONING' },
    );
    expect(await runpod.create(ORDER, 60)).toBe('abc');
    const { body } = calls[1];
    expect(body).toMatchObject({
      name: 'cluzn-4663-job-5',
      image: 'ubuntu',
      cloud: 'SECURE',
      gpu: { count: 1 },
      ports: ['22/tcp'],
      env: { PUBLIC_KEY: ORDER.sshKey },
    });
    expect(Date.parse(body.stopAt)).toBeGreaterThan(60 * 60_000);
    expect(JSON.stringify(body.cmd)).not.toContain('AAAA');
  });

  it('takes the machine it already rented for this job', async () => {
    const { calls, runpod } = make((/** @type {string} */ _, /** @type {string} */ path) =>
      path.includes('cursor')
        ? { pods: [{ id: 'old', name: 'cluzn-4663-job-5', status: 'RUNNING' }], pagination: {} }
        : { pods: [], pagination: { hasNextPage: true, nextCursor: 'x' } },
    );
    expect(await runpod.create(ORDER, 60)).toBe('old');
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
  });

  it('knows a no from a failure', async () => {
    const answer = (/** @type {number} */ status) =>
      make((/** @type {string} */ method) => (method === 'GET' ? none : status)).runpod.create(
        ORDER,
        60,
      );
    await expect(answer(422)).rejects.toMatchObject({ name: 'Refusal' });
    for (const status of [401, 429, 500]) {
      await expect(answer(status)).rejects.toMatchObject({ name: 'ProviderError', status });
    }
  });

  it('reads the state, and deletes', async () => {
    const direct = { host: '203.0.113.7', port: 22022, username: 'root' };
    /** @param {any} pod */
    const status = (pod) => make(() => pod).runpod.status('abc');
    expect(await status({ status: 'RUNNING', ssh: { direct } })).toEqual({
      state: 'running',
      connection: { host: '203.0.113.7', port: 22022, user: 'root' },
    });
    expect(await status({ status: 'RUNNING', ssh: { direct: null } })).toEqual({
      state: 'starting',
    });
    const evil = { ...direct, host: '-oProxyCommand=x' };
    expect(await status({ status: 'RUNNING', ssh: { direct: evil } })).toEqual({
      state: 'starting',
    });
    expect(await status({ status: 'EXITED' })).toEqual({ state: 'stopped' });
    expect(await status({ status: 'ERROR' })).toEqual({ state: 'broken' });
    expect(await status(404)).toEqual({ state: 'gone' });
    await expect(status(500)).rejects.toMatchObject({ status: 500 });
    await make(() => 204).runpod.stop('abc');
    await make(() => 404).runpod.stop('abc');
    await expect(make(() => 500).runpod.stop('abc')).rejects.toMatchObject({ status: 500 });
  });

  it('lists offers of models that are for sale', async () => {
    const { runpod } = make(() => ({
      gpus: [
        { id: 'NVIDIA GeForce RTX 4090', secure: true, price: { secure: 0.69 } },
        { id: 'NVIDIA L4', price: { secure: null } },
      ],
    }));
    expect(await runpod.listOffers()).toEqual([{ gpuName: 'RTX 4090', price: 690_000n }]);
  });
});

describe('Vast', () => {
  const make = (/** @type {any} */ answer) => {
    const { calls, fetcher } = server(answer);
    return { calls, vast: createVast({ key: KEY, chainId: 4663, fetcher }) };
  };

  it('rents the cheapest offer and adds the key', async () => {
    const { calls, vast } = make((/** @type {string} */ method, /** @type {string} */ path) => {
      if (method === 'GET') return { instances: [], next_token: null };
      if (path.includes('bundles')) return { offers: [{ id: 77, dph_total: 0.3 }] };
      if (method === 'PUT') return { success: true, new_contract: 9 };
      return { success: true };
    });
    expect(await vast.create(ORDER, 60)).toBe('9');
    expect(calls[2]).toMatchObject({
      path: '/api/v0/asks/77/',
      body: { label: 'cluzn-4663-job-5', runtype: 'ssh_direct' },
    });
    expect(calls[3]).toMatchObject({
      path: '/api/v0/instances/9/ssh',
      body: { ssh_key: ORDER.sshKey },
    });
  });

  it('says no when nothing is free, and adds the key to a machine from before', async () => {
    const empty = make((/** @type {string} */ method) =>
      method === 'GET' ? { instances: [] } : { offers: [] },
    );
    await expect(empty.vast.create(ORDER, 60)).rejects.toMatchObject({ name: 'Refusal' });
    const { calls, vast } = make((/** @type {string} */ method) =>
      method === 'GET' ? { instances: [{ id: 4, label: 'cluzn-4663-job-5' }] } : {},
    );
    expect(await vast.create(ORDER, 60)).toBe('4');
    expect(calls.map(({ method }) => method)).toEqual(['GET', 'POST']);
  });

  it('reads the state', async () => {
    /** @param {any} instances */
    const status = (instances) => make(() => ({ instances })).vast.status('9');
    const ports = { '22/tcp': [{ HostPort: '40022' }] };
    expect(
      await status({ actual_status: 'running', public_ipaddr: '203.0.113.7 ', ports }),
    ).toEqual({
      state: 'running',
      connection: { host: '203.0.113.7', port: 40022, user: 'root' },
    });
    expect(
      await status({ actual_status: 'running', ssh_host: 'ssh5.vast.ai', ssh_port: 12345 }),
    ).toMatchObject({ state: 'running', connection: { host: 'ssh5.vast.ai' } });
    expect(await status({ actual_status: 'loading' })).toEqual({ state: 'starting' });
    expect(await status({ actual_status: 'exited' })).toEqual({ state: 'stopped' });
    expect(await status({ actual_status: 'offline' })).toEqual({ state: 'broken' });
    expect(await status(null)).toEqual({ state: 'gone' });
  });
});

describe('the key of a provider', () => {
  it('is in no error and in no log', async () => {
    const { fetcher } = server(() => 500);
    const runpod = createRunpod({ key: KEY, chainId: 4663, fetcher });
    const error = await runpod.listOffers().catch((reason) => reason);
    expect(String(error) + JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(KEY);
  });
  it('decides who starts the machines', () => {
    expect(chooseProvider({ provider: 'runpod', chainId: 1 })).toBeNull();
    expect(chooseProvider({ provider: 'manual', key: KEY, chainId: 1 })).toBeNull();
    expect(chooseProvider({ provider: 'vast', key: KEY, chainId: 1 })?.name).toBe('vast');
    expect(chooseProvider({ provider: 'runpod', key: KEY, chainId: 1 })?.name).toBe('runpod');
  });
});

describe('the key of the operator', () => {
  const reader = /** @type {any} */ ({});
  // The first number that is a key. It has never held anything.
  const key = `0x${'1'.padStart(64, '0')}`;
  it('never signs on the network with real money', () => {
    expect(createSigner({ chain: robinhood, urls: [], reader, key })).toBeNull();
    expect(
      createSigner({ chain: { ...robinhood, testnet: false }, urls: [], reader, key }),
    ).toBeNull();
  });
  it('signs on the test network, when there is one', () => {
    expect(createSigner({ chain: robinhoodTestnet, urls: [], reader })).toBeNull();
    expect(createSigner({ chain: robinhoodTestnet, urls: [], reader, key })).toMatchObject({
      start: expect.any(Function),
      settle: expect.any(Function),
    });
  });
});

describe('the worker', () => {
  it('runs without the key of the operator, and says what stays off', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const values = {
      VITE_CHAIN: /** @type {const} */ ('mainnet'),
      DATABASE_URL: 'postgres://cluzn_app:x@localhost/x',
      FIELD_KEY: 'ab'.repeat(32),
    };
    expect(startCompute(values)).toMatchObject({ active: { name: 'manual' } });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('OPERATOR_PRIVATE_KEY is empty'));
    log.mockRestore();
    expect(readEnv(workerShape, {}).missing).not.toContain('OPERATOR_PRIVATE_KEY');
    expect(readEnv(workerShape, { OPERATOR_PRIVATE_KEY: 'x' }).invalid).toHaveLength(1);
    expect(describeSigning({ signs: false, hasKey: true })).toContain('never signs on mainnet');
    expect(describeSigning({ signs: true, hasKey: true })).toContain('Signing: on');
  });
  it('keeps the other parts working when one cannot start', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const stop = vi.fn();
    const stops = startParts([
      { name: 'Machines', start: () => null },
      {
        name: 'Broken',
        start() {
          throw new Error('no');
        },
      },
      { name: 'Indexer', start: () => [stop] },
    ]);
    expect(stops).toEqual([stop]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Machines: off'));
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Broken: off'));
  });
  it('says which settings are missing, by name', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(startCompute({ VITE_CHAIN: 'mainnet' })).toBeNull();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/needs DATABASE_URL, FIELD_KEY\./));
  });
});
