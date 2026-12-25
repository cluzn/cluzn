/**
 * @typedef {object} Part
 * @property {string} name
 * @property {() => (() => void)[] | null} start returns what stops it again, or null when something is
 *   missing for it. It has said by itself what that is.
 */

/**
 * Starts every part on its own. One that cannot start stays off, and the others work.
 *
 * @param {Part[]} parts
 * @returns {(() => void)[]} what stops the ones that run
 */
export function startParts(parts) {
  /** @type {(() => void)[]} */
  const stops = [];
  for (const { name, start } of parts) {
    try {
      const running = start();
      if (running) stops.push(...running);
      else console.warn(`${name}: off. Everything else keeps working.`);
    } catch (error) {
      console.error(
        `${name}: off, because it could not start. ${/** @type {Error} */ (error).message}`,
      );
    }
  }
  return stops;
}
