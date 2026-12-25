// The decisions of the indexer, in one place.

/** How often the chain is asked for something new. */
export const POLL = 10_000;
/** Without new events the database is left alone for this long. It goes to sleep, and that saves money. */
export const SAVE = 30 * 60_000;
/** Blocks behind the newest one, about twelve seconds. The last blocks can still change. */
export const SAFE = 100n;
/** Blocks in one question. The public node refuses more for a list of contracts. */
export const SPAN = 100_000n;
/** Events in one round of statements. */
export const BATCH = 1_000;
