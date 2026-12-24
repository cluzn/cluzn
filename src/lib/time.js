// All times are milliseconds, like Date.now(). Block times are seconds: pass them through
// fromChainSeconds first.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** @param {bigint | number} seconds */
export const fromChainSeconds = (seconds) => Number(seconds) * SECOND;

/** @param {number} amount @param {string} unit */
const count = (amount, unit) => `${amount} ${unit}${amount === 1 ? '' : 's'}`;

/**
 * The largest whole unit in a length of time: "3 days", "1 hour", "less than a minute".
 *
 * @param {number} ms
 */
export function describe(ms) {
  if (ms >= 365 * DAY) return count(Math.floor(ms / (365 * DAY)), 'year');
  if (ms >= 60 * DAY) return count(Math.floor(ms / (30 * DAY)), 'month');
  if (ms >= DAY) return count(Math.floor(ms / DAY), 'day');
  if (ms >= HOUR) return count(Math.floor(ms / HOUR), 'hour');
  if (ms >= MINUTE) return count(Math.floor(ms / MINUTE), 'minute');
  return 'less than a minute';
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "24 Jan 2027, 18:05", in the time zone of the visitor. @param {number} time */
export const formatDate = (time) => `${DATE.format(time)}, ${CLOCK.format(time)}`;

/** "24 Jan 2027". @param {number} time */
export const formatDay = (time) => DATE.format(time);

/**
 * @param {number} then
 * @param {number} [now]
 */
export function relativeTime(then, now = Date.now()) {
  const distance = Math.abs(now - then);
  if (distance < MINUTE) return 'just now';
  return then < now ? `${describe(distance)} ago` : `in ${describe(distance)}`;
}

/**
 * @param {number} due
 * @param {number} [now]
 */
export function dueIn(due, now = Date.now()) {
  if (due === now) return 'Due now';
  return due > now ? `Due in ${describe(due - now)}` : `Late by ${describe(now - due)}`;
}

/**
 * "2d 04:05:09", or "04:05:09" under a day. Never below zero.
 *
 * @param {number} ms
 */
export function formatCountdown(ms) {
  // Rounded up, so that it reads 00:00:00 only when the time is really over.
  const total = Math.max(0, Math.ceil(ms / SECOND));
  const days = Math.floor(total / 86400);
  const clock = [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  return days > 0 ? `${days}d ${clock}` : clock;
}

/**
 * Writes the time left into `element` once per second, only while it is on screen in a visible tab.
 *
 * @param {HTMLElement} element
 * @param {number} target
 * @param {{ onEnd?: () => void }} [options] onEnd runs once, the first time the end is seen
 * @returns {() => void} stops the countdown
 */
export function countdown(element, target, { onEnd } = {}) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let onScreen = false;
  let stopped = false;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener('visibilitychange', update);
  };
  const tick = () => {
    const left = target - Date.now();
    element.textContent = formatCountdown(left);
    if (left <= 0) {
      stop();
      onEnd?.();
      return;
    }
    // Aimed at the next change of the shown second, so that it does not drift or skip one.
    timer = setTimeout(tick, left % SECOND || SECOND);
  };
  function update() {
    clearTimeout(timer);
    if (!stopped && onScreen && !document.hidden) tick();
  }

  const observer = new IntersectionObserver((entries) => {
    onScreen = entries.at(-1)?.isIntersecting ?? false;
    update();
  });
  element.textContent = formatCountdown(target - Date.now());
  observer.observe(element);
  document.addEventListener('visibilitychange', update);
  return stop;
}
