// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchApi } from '../../src/shell/api-status.js';

let up = false;
let hidden = false;
const ask = vi.fn(async () => new Response('{}', { status: up ? 200 : 500 }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.stubGlobal('fetch', ask);
  ask.mockClear();
  [up, hidden] = [false, false];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('notices when the API is back, and then stops asking', async () => {
  const show = vi.fn();
  await watchApi(show);
  expect(show.mock.calls).toEqual([['Down']]);
  up = true;
  await vi.advanceTimersByTimeAsync(3_000);
  expect(show).toHaveBeenLastCalledWith('Working');
  await vi.advanceTimersByTimeAsync(600_000);
  expect(ask).toHaveBeenCalledTimes(2);
});

it('asks less and less often, and never for a hidden page', async () => {
  await watchApi(() => {});
  // After 3, 6, 12, 24 and 48 seconds, then once a minute.
  await vi.advanceTimersByTimeAsync(93_000);
  expect(ask).toHaveBeenCalledTimes(6);
  hidden = true;
  await vi.advanceTimersByTimeAsync(600_000);
  expect(ask).toHaveBeenCalledTimes(6);
  hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
  expect(ask).toHaveBeenCalledTimes(7);
});
