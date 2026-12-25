// Taking the assistant away from everybody else, and using a copied request.
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_AGE, createVerifier, sign } from '../../../server/ai/signature.js';
import { SECRET, silent, startFake } from '../../ollama/fake.js';

/** @type {{ stop: () => void } | undefined} */
let running;
afterEach(() => running?.stop());

/** A hundred connections take a while next to all the other tests. */
const PATIENT = { timeout: 10_000 };

describe('a copied request', () => {
  const now = 1_800_000_000_000;

  it('is worth nothing after the worker was started again', () => {
    let clock = now;
    const headers = sign(SECRET, 'body', now + 1_000);
    clock = now + 1_000;
    expect(createVerifier(SECRET, () => now)(headers, 'body')).toBe(true);
    // Well within its minute, but a new worker does not know that it was here.
    clock += 10_000;
    const again = createVerifier(SECRET, () => clock);
    expect(again(headers, 'body')).toBe(false);
    expect(again(sign(SECRET, 'body', clock), 'body')).toBe(true);
  });

  it('does not come back when its nonce is forgotten', () => {
    let clock = now;
    const verify = createVerifier(SECRET, () => clock);
    // Signed by a clock that is ahead, so it is remembered longer.
    const early = sign(SECRET, 'body', now + MAX_AGE);
    expect(verify(early, 'body')).toBe(true);
    for (const wait of [MAX_AGE, 2 * MAX_AGE, 2 * MAX_AGE + 1]) {
      clock = now + wait;
      verify(sign(SECRET, 'other', clock), 'other');
      expect(verify(early, 'body')).toBe(false);
    }
  });
});

describe('100 open questions', () => {
  /** @param {number} many @param {(i: number) => string} visitor */
  async function flood(many, visitor) {
    const fake = await startFake([silent()]);
    running = fake;
    const stop = new AbortController();
    /** @type {string[]} */
    const refused = [];
    const messages = [{ role: /** @type {const} */ ('user'), content: 'Hi' }];
    const asked = Array.from({ length: many }, async (_, i) => {
      try {
        const request = { messages, tools: [], visitor: visitor(i) };
        const pieces = fake.gateway.chat(request, stop.signal);
        while (!(await pieces.next()).done);
      } catch (error) {
        const { code } = /** @type {any} */ (error);
        if (!stop.signal.aborted) refused.push(code);
      }
    });
    return { ...fake, refused, stop, done: Promise.all(asked) };
  }

  it('of one visitor leave room for the others', { timeout: 30_000 }, async () => {
    const { refused, stop, done, url } = await flood(100, () => 'one');
    await expect.poll(() => refused.length, PATIENT).toBe(98);
    expect(new Set(refused)).toEqual(new Set(['yours']));
    const health = await fetch(`${url}/health`, { headers: sign(SECRET, '') });
    expect(await health.json()).toMatchObject({ waiting: 1 });
    stop.abort();
    await done;
  });

  it(
    'of 100 visitors are refused above the queue, and leave nothing behind',
    { timeout: 30_000 },
    async () => {
      const { refused, stop, done, url, seen } = await flood(100, (i) => `visitor ${i}`);
      // One is answered and ten wait.
      await expect.poll(() => refused.length, PATIENT).toBe(89);
      expect(new Set(refused)).toEqual(new Set(['busy']));
      expect(seen).toHaveLength(1);
      stop.abort();
      await done;
      await expect
        .poll(
          async () => (await fetch(`${url}/health`, { headers: sign(SECRET, '') })).json(),
          PATIENT,
        )
        .toMatchObject({ waiting: 0 });
    },
  );
});
