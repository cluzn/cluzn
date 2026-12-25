// The decisions of the operator service, in one place.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Added to what the provider asks. 2,000 is 20%. */
export const MARGIN_BPS = 2_000;
/** Older prices cannot be bought after 24 hours, so an unchanged one is proposed again before that. */
export const REFRESH_AFTER = 18 * HOUR;

/** How long a rented machine may take until it answers. */
export const START_PATIENCE = 30 * MINUTE;
/** How long a rented machine that answers may wait for its start on the chain. It costs money. */
export const READY_PATIENCE = 6 * HOUR;

/** Until a machine starts on the chain we pay for it and the buyer does not. So nobody may ask for that
 * without an end. All of these are for 24 hours, and only for machines that are rented by themselves. */
export const MOST = Object.freeze({
  /** Machines of one buyer that are being prepared at the same time. */
  preparing: 2,
  /** Machines of one buyer that were rented and never started. */
  failed: 3,
  /** The same for all buyers together, because a new wallet costs nothing. */
  failedInAll: 20,
  /** Machines that one buyer may start. Each one costs us more than its first minutes bring in. */
  started: 24,
});

/** The disk of a machine in GB. */
export const DISK = 40;

export const EVERY = Object.freeze({
  /** Looks at the chain, and moves every open job one step on. */
  jobs: 15_000,
  /** Stops what has reached its limit. */
  watchdog: 30_000,
  prices: HOUR,
  check: 24 * HOUR,
  /** How often the worker tells that it is there: while it works, and while there is nothing to do.
   * The database goes to sleep when nobody writes, and that saves money. */
  reportBusy: MINUTE,
  reportIdle: 30 * MINUTE,
});
