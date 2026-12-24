// Loads what talks to wallets. It is large, so no page gets it before somebody needs it.

/**
 * @typedef {ReturnType<typeof import('./connection.js').connectionOf> & {
 *   ready: Promise<unknown>,
 *   open: () => Promise<void>,
 * }} Client
 *   ready: an earlier connection was picked up again, or there was none.
 *   open: shows the wallets and settles when that window is closed.
 */

/** @type {Promise<Client> | null} */
let loading = null;

/** @returns {Promise<Client>} */
async function create() {
  try {
    const { createAppKitClient } = await import('./appkit.js');
    return createAppKitClient();
  } catch (error) {
    console.warn(
      'The wallet window could not be loaded. Only installed wallets are offered.',
      error,
    );
    const { createInstalledClient } = await import('./installed.js');
    return createInstalledClient();
  }
}

export function loadClient() {
  loading ??= create().catch((error) => {
    // The next press gets a new chance.
    loading = null;
    throw error;
  });
  return loading;
}
