/**
 * @template S
 * @typedef {object} Store
 * @property {() => S} get
 * @property {(next: S) => void} set replaces the whole state
 * @property {(change: (state: S) => S) => void} update must return a new object, not a changed one
 * @property {<V>(selector: (state: S) => V, fn: (value: V, previous: V) => void) => () => void} subscribe
 */

/**
 * A small observable store. A subscriber hears only about the value it selected, and only when that
 * value is a different one.
 *
 * @template S
 * @param {S} initial
 * @returns {Store<S>}
 */
export function createStore(initial) {
  let state = initial;
  /** @type {Set<() => void>} */
  const checks = new Set();

  /** @param {S} next */
  const set = (next) => {
    if (Object.is(state, next)) return;
    state = next;
    // A copy, so that subscribing or leaving inside a callback does not disturb this round.
    for (const check of [...checks]) if (checks.has(check)) check();
  };

  return {
    get: () => state,
    set,
    update: (change) => set(change(state)),
    subscribe(selector, fn) {
      let selected = selector(state);
      const check = () => {
        const value = selector(state);
        if (Object.is(value, selected)) return;
        const previous = selected;
        // Stored before the call: a callback may set the store again.
        selected = value;
        fn(value, previous);
      };
      checks.add(check);
      return () => {
        checks.delete(check);
      };
    },
  };
}
