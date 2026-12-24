// What the browser remembers between pages. Never a secret: only that there was a connection, whose
// session it is, and which transactions still wait.
export const CONNECTION = 'cluzn.connected';
export const SESSION = 'cluzn.session';
export const TRANSACTIONS = 'cluzn.transactions';

/** Browsers can forbid storage. The site then works, but forgets everything with the page. */
export function safeStorage() {
  /** @type {Map<string, string>} */
  const memory = new Map();
  /** @template T @param {() => T} work @param {() => T} instead @returns {T} */
  const attempt = (work, instead) => {
    try {
      return work();
    } catch {
      // Private windows and full disks throw here.
      return instead();
    }
  };
  return {
    getItem: (/** @type {string} */ key) =>
      attempt(
        () => localStorage.getItem(key),
        () => memory.get(key) ?? null,
      ),
    setItem: (/** @type {string} */ key, /** @type {string} */ value) =>
      attempt(
        () => localStorage.setItem(key, value),
        () => void memory.set(key, value),
      ),
    removeItem: (/** @type {string} */ key) =>
      attempt(
        () => localStorage.removeItem(key),
        () => void memory.delete(key),
      ),
  };
}
