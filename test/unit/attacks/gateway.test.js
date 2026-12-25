// Using a copied request.
import { describe, expect, it } from 'vitest';
import { MAX_AGE, createVerifier, sign } from '../../../server/ai/signature.js';
import { SECRET } from '../../ollama/fake.js';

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
