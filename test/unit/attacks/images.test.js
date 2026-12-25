// Image names and SSH keys end up at a provider of machines, together with our API key.
import { describe, expect, it, vi } from 'vitest';
import { checkImage, checkSshKey, looksPrivate } from '../../../src/domain/spec.js';
import { createRunpod } from '../../../worker/compute/runpod.js';
import { createVast } from '../../../worker/compute/vast.js';

const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

describe('the name of an image', () => {
  it('never leads into the network of the provider', () => {
    for (const name of [
      'localhost/x',
      '127.0.0.1/x',
      '10.0.0.5/team/x:1',
      '169.254.169.254/latest/meta-data',
      '2130706433.0/x',
      'registry.internal/x',
      'nas.local/x',
      'git.corp/x',
      'metadata.google.internal/x',
      'db.home.arpa/x',
    ]) {
      expect(checkImage(name), name).toMatchObject({ ok: false });
    }
    for (const name of [
      'library/ubuntu',
      'ghcr.io/a/b',
      'local/x',
      'quay.io/a/b:1',
      'ubuntu:24.04',
    ]) {
      expect(checkImage(name), name).toEqual({ ok: true, value: name });
    }
  });

  it('is judged at once, however it is written', () => {
    const start = performance.now();
    for (const piece of ['a-', 'a.', 'a_', 'a/', 'a', '-', 'a--', 'a.a-']) {
      checkImage(`${piece.repeat(120)}!`);
      checkImage(`${piece.repeat(60)}/${piece.repeat(60)}:${piece}`);
    }
    looksPrivate(`${'abc '.repeat(4_000)}!`);
    looksPrivate(`${' '.repeat(16_000)}!`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('an SSH key', () => {
  it('is one line without anything that a shell reads', () => {
    for (const text of [
      `${KEY}\nssh-ed25519 AAAA other`,
      `command="reboot" ${KEY}`,
      'ssh-ed25519 $(reboot)',
      'ssh-ed25519 `id`',
      'ssh-ed25519 AAAA";reboot;"',
    ]) {
      expect(checkSshKey(text), text).toMatchObject({ ok: false });
    }
    // What comes after the key is a comment, and it stays behind.
    expect(checkSshKey(`${KEY} "; reboot #`)).toEqual({ ok: true, value: KEY });
  });
});

describe('an order at a provider', () => {
  const image = 'a/b:1';
  const order = { jobId: 5n, gpuName: 'RTX 4090', image, sshKey: KEY };

  it('carries both as values, and the command is always the same', async () => {
    /** @type {any[]} */
    const bodies = [];
    const fetcher = vi.fn(
      async (/** @type {string} */ _url, /** @type {any} */ { method, body }) => {
        if (body) bodies.push(JSON.parse(body));
        return new Response(JSON.stringify(method === 'POST' ? { id: 'pod' } : { pods: [] }));
      },
    );
    const runpod = createRunpod({ key: 'k', chainId: 1, fetcher: /** @type {any} */ (fetcher) });
    await runpod.create(order, 60);
    await runpod.create({ ...order, image: 'c/d:2', sshKey: `${KEY}x` }, 60);
    expect(bodies[0]).toMatchObject({ image, env: { PUBLIC_KEY: KEY } });
    expect(bodies[1].cmd).toEqual(bodies[0].cmd);
    expect(JSON.stringify(bodies[0].cmd)).not.toContain('AAAA');
  });

  it('goes to Vast without any command', async () => {
    /** @type {any[]} */
    const bodies = [];
    const fetcher = vi.fn(async (/** @type {string} */ url, /** @type {any} */ { body }) => {
      if (body) bodies.push(JSON.parse(body));
      if (url.includes('bundles')) return new Response('{"offers":[{"id":7,"dph_total":0.3}]}');
      return new Response(url.includes('asks') ? '{"new_contract":9}' : '{"instances":[]}');
    });
    const vast = createVast({ key: 'k', chainId: 1, fetcher: /** @type {any} */ (fetcher) });
    await vast.create(order, 60);
    const rent = bodies.find((body) => body.image);
    expect(rent.image).toBe(image);
    expect(Object.keys(rent)).not.toContain('onstart');
    expect(bodies.at(-1)).toEqual({ ssh_key: KEY });
  });
});
