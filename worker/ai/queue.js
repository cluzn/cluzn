/** One after the other. @param {number} most how many may wait */
export function createQueue(most) {
  /** @type {{ go: () => void, moved: (place: number) => void }[]} */
  const waiting = [];
  let busy = false;

  const next = () => {
    const first = waiting.shift();
    busy = first !== undefined;
    first?.go();
    for (const [i, { moved }] of waiting.entries()) moved(i + 1);
  };

  return {
    waiting: () => waiting.length,
    isBusy: () => busy,
    isFull: () => busy && waiting.length >= most,

    /**
     * Waits for its turn, does the work and lets the next one in.
     *
     * @template T
     * @param {() => Promise<T>} work
     * @param {{ signal: AbortSignal, moved?: (place: number) => void }} options moved: hears its place, 1 is the next
     * @returns {Promise<T>}
     */
    async run(work, { signal, moved = () => {} }) {
      signal.throwIfAborted();
      if (busy) {
        await new Promise((resolve, reject) => {
          const entry = { go: () => resolve(null), moved };
          waiting.push(entry);
          moved(waiting.length);
          signal.addEventListener(
            'abort',
            () => {
              const place = waiting.indexOf(entry);
              if (place === -1) return;
              waiting.splice(place, 1);
              for (const [i, other] of waiting.entries()) if (i >= place) other.moved(i + 1);
              reject(signal.reason);
            },
            { once: true },
          );
        });
      }
      busy = true;
      try {
        return await work();
      } finally {
        next();
      }
    },
  };
}
