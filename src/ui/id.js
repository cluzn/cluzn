let last = 0;

/** Ids that tie labels, hints and errors to their control. @param {string} prefix */
export function nextId(prefix) {
  last += 1;
  return `${prefix}-${last}`;
}
