/** @param {number} value @param {number} low @param {number} high */
export const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

const FOLLOW = 9;
const SETTLED = 0.0005;

/**
 * Follows how far a pinned section has been scrolled, from 0 to 1, a little behind the finger.
 * Works only while the section is on screen and still has somewhere to go.
 *
 * @param {HTMLElement} section
 * @param {HTMLElement} stage the part of it that stays in place
 * @param {(progress: number) => void} apply
 */
export function scrub(section, stage, apply) {
  let frame = 0;
  let last = 0;
  /** @type {number | null} */
  let current = null;

  const target = () => {
    const way = section.offsetHeight - stage.offsetHeight;
    return way > 0 ? clamp(-section.getBoundingClientRect().top / way, 0, 1) : 1;
  };
  const tick = (/** @type {number} */ now) => {
    const delta = Math.min((now - last) / 1000, 0.05);
    last = now;
    const goal = target();
    // Someone who arrives in the middle sees the middle, not a replay of the way there.
    if (current === null) current = goal;
    else current += (goal - current) * (1 - Math.exp(-delta * FOLLOW));
    const there = Math.abs(goal - current) < SETTLED;
    if (there) current = goal;
    apply(current);
    frame = there ? 0 : requestAnimationFrame(tick);
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const observer = new IntersectionObserver(([entry]) => {
    window.removeEventListener('scroll', wake);
    if (!entry.isIntersecting) return;
    window.addEventListener('scroll', wake, { passive: true });
    wake();
  });
  observer.observe(section);
  window.addEventListener('resize', wake);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener('scroll', wake);
    window.removeEventListener('resize', wake);
  };
}
