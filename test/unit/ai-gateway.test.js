import { afterEach, describe, expect, it } from 'vitest';
import { createVerifier, sign } from '../../server/ai/signature.js';
import { createQueue } from '../../worker/ai/queue.js';
import { MODEL, SECRET, broken, says, silent, startFake } from '../ollama/fake.js';

const request = { messages: [{ role: /** @type {const} */ ('user'), content: 'Hi' }], tools: [] };

/** @type {{ stop: () => void } | undefined} */
let running;
afterEach(() => running?.stop());
/** @param {Parameters<typeof startFake>} options */
const start = async (...options) => {
  const fake = await startFake(...options);
  running = fake;
  return fake;
};
/** @param {string} url @param {string} body @param {Record<string, string>} [headers] */
const post = (url, body, headers = sign(SECRET, body)) =>
  fetch(`${url}/chat`, { method: 'POST', body, headers });
/** @param {AsyncIterable<any>} pieces */
const all = async (pieces) => {
  const list = [];
  for await (const piece of pieces) list.push(piece);
  return list;
};

describe('the signature', () => {
  const now = 1_800_000_000_000;
  it('is good once, for 60 seconds and for this body', () => {
    let clock = now;
    const verify = createVerifier(SECRET, () => clock);
    const headers = sign(SECRET, 'body', now);
    expect(verify(headers, 'other')).toBe(false);
    expect(verify(headers, 'body')).toBe(true);
    expect(verify(headers, 'body')).toBe(false);
    const late = sign(SECRET, 'body', now);
    clock = now + 60_001;
    expect(verify(late, 'body')).toBe(false);
    clock = now - 60_001;
    expect(verify(late, 'body')).toBe(false);
  });

  it('needs the right secret and complete headers', () => {
    const verify = createVerifier(SECRET, () => now);
    expect(verify(sign('cd'.repeat(32), 'body', now), 'body')).toBe(false);
    expect(verify({}, 'body')).toBe(false);
    expect(verify({ ...sign(SECRET, 'body', now), 'x-cluzn-signature': 'zz' }, 'body')).toBe(false);
  });
});

describe('the gateway', () => {
  it('refuses what is not signed, also a question about its health', async () => {
    const { url, seen } = await start([says('Hi')]);
    const body = JSON.stringify(request);
    expect((await post(url, body, {})).status).toBe(401);
    expect((await fetch(`${url}/health`)).status).toBe(401);
    const headers = sign(SECRET, body);
    expect((await post(url, body, headers)).status).toBe(200);
    expect((await post(url, body, headers)).status).toBe(401);
    expect(seen).toHaveLength(1);
  });

  it('takes no other model, no options and nothing large', async () => {
    const { url, seen } = await start([says('Hi')], { body: 2_000 });
    expect((await post(url, JSON.stringify({ ...request, model: 'big' }))).status).toBe(400);
    expect((await post(url, JSON.stringify({ ...request, options: {} }))).status).toBe(400);
    expect((await post(url, 'x'.repeat(2_001))).status).toBe(413);
    expect((await fetch(`${url}/api/tags`)).status).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it('says how it is, and that it is ready only after the first round', async () => {
    const { gateway, door } = await start([says('Hi')]);
    expect(await gateway.health()).toEqual({ state: 'starting', model: MODEL });
    await door.warmUp(request, new AbortController().signal);
    expect(await gateway.health()).toEqual({ state: 'ready', model: MODEL });
    door.server.close();
    door.server.closeAllConnections();
    expect(await gateway.health()).toEqual({ state: 'offline', model: null });
  });

  it('forwards the text and sets the model by itself', async () => {
    const { gateway, seen } = await start([says('All is well')]);
    const text = (await all(gateway.chat(request))).map((piece) => piece.text).join('');
    expect(text).toBe('All is well');
    expect(seen[0]).toMatchObject({ model: MODEL, think: false, options: { num_predict: 600 } });
  });

  it('keeps the model in memory with the same options, and only between two rounds', async () => {
    const { door, seen, gateway } = await start([says('Hi'), silent()], { time: 300 });
    await all(gateway.chat(request));
    const round = all(gateway.chat(request)).catch(() => {});
    await expect.poll(() => seen.length).toBe(2);
    await door.stay();
    expect(seen).toHaveLength(2);
    await round;
    door.stay().catch(() => {});
    await expect.poll(() => seen.length).toBe(3);
    // Other options would make Ollama load the model again.
    expect(seen[2]).toMatchObject({ messages: [], options: seen[0].options });
  });

  it('gives up after its time, and tells a broken stream from a whole one', async () => {
    const late = await start([silent()], { time: 80 });
    await expect(all(late.gateway.chat(request))).rejects.toMatchObject({ code: 'timeout' });
    late.stop();
    const cut = await start([broken(says('Half an answer'))]);
    // Ollama ended without its last line, so the gateway passes on that there is no end.
    await expect(all(cut.gateway.chat(request))).rejects.toMatchObject({ code: 'broken' });
  });
});

describe('the queue', () => {
  it('works on one at a time, tells the place and forgets who left', async () => {
    const queue = createQueue(2);
    const signal = new AbortController().signal;
    /** @type {string[]} */
    const log = [];
    /** @type {() => void} */
    let finish = () => {};
    const first = queue.run(() => new Promise((resolve) => (finish = () => resolve(1))), {
      signal,
    });
    const leaving = new AbortController();
    const second = queue.run(async () => log.push('second'), { signal: leaving.signal });
    const third = queue.run(async () => log.push('third'), {
      signal,
      moved: (place) => log.push(`place ${place}`),
    });
    expect(queue.isFull()).toBe(true);
    leaving.abort(new Error('left'));
    await expect(second).rejects.toThrow('left');
    finish();
    await Promise.all([first, third]);
    expect(log).toEqual(['place 2', 'place 1', 'third']);
    expect(queue.isFull()).toBe(false);
  });
});
