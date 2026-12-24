// One scroll listener for the whole page. Everything that follows the scroll position asks here, and
// all of it runs once per frame, after the browser has scrolled.

/** @type {Set<() => void>} */
const followers = new Set();
let frame = 0;

function run() {
  frame = 0;
  for (const follow of followers) follow();
}
function wake() {
  frame ||= requestAnimationFrame(run);
}

/**
 * Calls `follow` after the page was scrolled or the window changed its size.
 *
 * @param {() => void} follow
 * @returns {() => void} call it to stop
 */
export function onScroll(follow) {
  if (followers.size === 0) {
    window.addEventListener('scroll', wake, { passive: true });
    window.addEventListener('resize', wake);
  }
  followers.add(follow);
  return () => {
    followers.delete(follow);
    if (followers.size > 0) return;
    window.removeEventListener('scroll', wake);
    window.removeEventListener('resize', wake);
  };
}
