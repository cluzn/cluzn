/**
 * Does something again and again, with a pause after each time. A failure is written down and the next
 * time comes anyway.
 *
 * @param {string} name
 * @param {number} every milliseconds
 * @param {() => Promise<unknown>} work
 * @returns {() => void} stops it after the round that runs now
 */
export function repeat(name, every, work) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let stopped = false;
  const round = async () => {
    try {
      await work();
    } catch (error) {
      console.warn(`${name}: ${/** @type {Error} */ (error).message}`);
    }
    if (!stopped) timer = setTimeout(round, every);
  };
  void round();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
