// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countdown,
  dueIn,
  formatCountdown,
  fromChainSeconds,
  relativeTime,
} from '../../src/lib/time.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 0, 15, 12);

describe('words for time', () => {
  it.each([
    [0, 'just now'],
    [-59 * SECOND, 'just now'],
    [-MINUTE, '1 minute ago'],
    [-59 * MINUTE, '59 minutes ago'],
    [-HOUR, '1 hour ago'],
    [-2 * DAY, '2 days ago'],
    [-90 * DAY, '3 months ago'],
    [-364 * DAY, '12 months ago'],
    [-800 * DAY, '2 years ago'],
    [5 * MINUTE, 'in 5 minutes'],
  ])('relativeTime %i ms from now', (offset, text) => {
    expect(relativeTime(NOW + offset, NOW)).toBe(text);
  });

  it.each([
    [3 * DAY, 'Due in 3 days'],
    [90 * MINUTE, 'Due in 1 hour'],
    [10 * SECOND, 'Due in less than a minute'],
    [0, 'Due now'],
    [-2 * DAY, 'Late by 2 days'],
  ])('dueIn %i ms from now', (offset, text) => expect(dueIn(NOW + offset, NOW)).toBe(text));

  it.each([
    [0, '00:00:00'],
    [-5000, '00:00:00'],
    [1, '00:00:01'],
    [61 * SECOND, '00:01:01'],
    [DAY - SECOND, '23:59:59'],
    [2 * DAY + 4 * HOUR + 5 * MINUTE + 9 * SECOND, '2d 04:05:09'],
  ])('formatCountdown(%i)', (ms, text) => expect(formatCountdown(ms)).toBe(text));

  it('turns block time into milliseconds', () => {
    expect(fromChainSeconds(1_700_000_000n)).toBe(1_700_000_000_000);
  });
});

describe('countdown', () => {
  /** @type {(visible: boolean) => void} */
  let scroll;
  let observing = false;
  /** @type {HTMLElement} */
  let element;

  /** @type {(() => void)[]} */
  let running = [];
  /** @type {typeof countdown} */
  const start = (...args) => {
    const stop = countdown(...args);
    running.push(stop);
    return stop;
  };

  /** @param {boolean} hidden */
  const setTabHidden = (hidden) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    element = document.createElement('span');
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        /** @param {(entries: { isIntersecting: boolean }[]) => void} callback */
        constructor(callback) {
          scroll = (isIntersecting) => callback([{ isIntersecting }]);
        }
        observe() {
          observing = true;
        }
        disconnect() {
          observing = false;
        }
      },
    );
  });
  afterEach(() => {
    // Otherwise a countdown from one test hears the events of the next.
    for (const stop of running) stop();
    running = [];
    vi.useRealTimers();
  });

  it('shows the time at once and then counts once per second', () => {
    start(element, NOW + 10 * SECOND);
    expect(element.textContent).toBe('00:00:10');
    scroll(true);
    const write = vi.spyOn(element, 'textContent', 'set');
    vi.advanceTimersByTime(3 * SECOND);
    expect(element.textContent).toBe('00:00:07');
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('has no timer while off screen or in a hidden tab, and catches up after', () => {
    start(element, NOW + MINUTE);
    expect(vi.getTimerCount()).toBe(0);
    scroll(true);
    expect(vi.getTimerCount()).toBe(1);
    scroll(false);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20 * SECOND);
    expect(element.textContent).toBe('00:01:00');
    scroll(true);
    expect(element.textContent).toBe('00:00:40');
    setTabHidden(true);
    expect(vi.getTimerCount()).toBe(0);
    setTabHidden(false);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('ends once, at zero, and leaves nothing behind', () => {
    const onEnd = vi.fn();
    start(element, NOW + 1500, { onEnd });
    scroll(true);
    vi.advanceTimersByTime(1499);
    expect(onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10 * SECOND);
    setTabHidden(false);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(element.textContent).toBe('00:00:00');
    expect(vi.getTimerCount()).toBe(0);
    expect(observing).toBe(false);
  });

  it('stops when asked', () => {
    const stop = start(element, NOW + MINUTE);
    scroll(true);
    stop();
    setTabHidden(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(observing).toBe(false);
  });
});
