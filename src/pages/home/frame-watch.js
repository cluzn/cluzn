const LIMIT = 40;
const LONG_ENOUGH = 2000;
// A longer break is a hidden tab or a sleeping computer, not a slow one.
const BREAK = 700;

/**
 * Calls `onSlow` once when the frame rate stays under 40 for two seconds.
 *
 * @param {() => void} onSlow
 * @returns {(now: number) => void} call it on every frame
 */
export function frameWatch(onSlow) {
  let last = 0;
  let slowSince = 0;
  let average = 1000 / 60;
  let done = false;
  return (now) => {
    const gap = now - last;
    last = now;
    if (done) return;
    if (gap > BREAK || gap <= 0) {
      slowSince = 0;
      average = 1000 / 60;
      return;
    }
    average += (gap - average) * 0.1;
    if (average <= 1000 / LIMIT) slowSince = 0;
    else if (!slowSince) slowSince = now;
    else if (now - slowSince >= LONG_ENOUGH) {
      done = true;
      onSlow();
    }
  };
}
