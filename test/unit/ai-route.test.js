import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/create-app.js';
import { readEvents } from '../../src/lib/events.js';
import { fakeServices } from '../services.js';
import { SECRET, asks, broken, says, startFake } from '../ollama/fake.js';
import { createGateway } from '../../server/ai/gateway.js';

const SITE = 'https://cluzn.example';
/** @type {{ stop: () => void } | undefined} */
let running;
afterEach(() => running?.stop());

/** @param {{ gateway: any, counts?: Record<string, number> }} options counts: what the counter of a limit says */
function start({ gateway, counts = {} }) {
  /** @type {string[]} */
  const counted = [];
  const sql = vi.fn(async (/** @type {any} */ _strings, /** @type {any[]} */ ...values) => {
    const key = String(values[0]);
    counted.push(key);
    return [{ count: counts[key.split(':')[0]] ?? 1, wait: 60 }];
  });
  const { handle } = createApp({
    services: fakeServices({ db: { sql, tx: vi.fn() }, gateway, deployed: true }),
    origins: [SITE],
    ipSecret: 'secret',
    router: { logError: vi.fn() },
  });
  const ask = (/** @type {object} */ body) =>
    handle(
      new Request(`${SITE}/api/ai/ask`, {
        method: 'POST',
        headers: { origin: SITE, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { ip: '203.0.113.9' },
    );
  return { ask, counted };
}
/** @param {Response} response */
async function events(response) {
  const decoder = new TextDecoder();
  const list = [];
  const pieces = (async function* () {
    for await (const chunk of /** @type {any} */ (response.body)) yield decoder.decode(chunk);
  })();
  for await (const event of readEvents(pieces)) list.push(event);
  return list;
}

describe('POST /api/ai/ask', () => {
  it('says at once that the assistant is offline, and counts no question for it', async () => {
    const none = start({ gateway: null });
    const response = await none.ask({ question: 'Hello?' });
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatchObject({
      code: 'ai_offline',
      message: 'Ask Cluzn is offline right now.',
    });
    expect(none.counted.some((key) => key.startsWith('aiDay'))).toBe(false);

    const dead = start({ gateway: createGateway({ url: 'http://127.0.0.1:9', secret: SECRET }) });
    expect((await (await dead.ask({ question: 'Hello?' })).json()).error.code).toBe('ai_offline');
  });

  it('streams the steps and the answer', async () => {
    const fake = await startFake([asks(['cluzn_nothing', {}]), says('I only know Cluzn.')]);
    running = fake;
    await fake.door.warmUp({ messages: [], tools: [] }, new AbortController().signal);
    fake.seen.length = 0;
    const { ask, counted } = start({ gateway: fake.gateway });
    const response = await ask({ question: 'Hello?' });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const list = await events(response);
    expect(list.map(({ type }) => type)).toEqual([
      'status',
      'status',
      'status',
      ...Array.from({ length: 4 }, () => 'token'),
      'done',
    ]);
    expect(list.at(-1)).toMatchObject({
      answer: { kind: 'checked', text: 'I only know Cluzn.' },
      threadId: null,
      saved: false,
    });
    expect(counted.filter((key) => key.startsWith('aiDay:ip:'))).toHaveLength(1);
  });

  it('tells the visitor when the stream of the model breaks', async () => {
    const fake = await startFake([says('Hi'), broken(says('Half an'))]);
    running = fake;
    await fake.door.warmUp({ messages: [], tools: [] }, new AbortController().signal);
    const { ask } = start({ gateway: fake.gateway });
    const list = await events(await ask({ question: 'Hello?' }));
    expect(list.at(-1)).toMatchObject({ type: 'error', code: 'ai_broken' });
  });

  it('gives a visitor five questions a day', async () => {
    const fake = await startFake([says('Hi')]);
    running = fake;
    await fake.door.warmUp({ messages: [], tools: [] }, new AbortController().signal);
    const { ask } = start({ gateway: fake.gateway, counts: { aiDay: 6 } });
    const response = await ask({ question: 'Hello?' });
    expect(response.status).toBe(429);
    expect((await response.json()).error.message).toContain('all 5 questions for today');
  });

  it('takes no long question, no foreign conversation and nothing extra', async () => {
    const ready = { health: async () => ({ state: 'ready', model: 'm' }), chat: vi.fn() };
    const { ask } = start({ gateway: ready });
    expect((await ask({ question: ' ' })).status).toBe(400);
    expect((await ask({ question: 'x'.repeat(2_001) })).status).toBe(400);
    expect((await ask({ question: 'Hi', model: 'other' })).status).toBe(400);
    const id = '8b0ec7f4-6c0a-4b43-9c7b-0a4a5a1f2a11';
    expect((await ask({ question: 'Hi', threadId: id })).status).toBe(404);
    expect(ready.chat).not.toHaveBeenCalled();
  });
});
