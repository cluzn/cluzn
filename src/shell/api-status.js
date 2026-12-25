import { api } from '../lib/http.js';

const SLOW = 1500;
const FIRST_WAIT = 3_000;
const LONGEST_WAIT = 60_000;

/** @typedef {'Working' | 'Slow' | 'Down' | 'Not started'} ServiceWord */

/** Asks the API once and says how it is doing. @returns {Promise<ServiceWord>} */
export async function checkApi() {
  const start = performance.now();
  try {
    await api('/api/health');
  } catch (error) {
    console.warn('The API did not answer', error);
    return 'Down';
  }
  return performance.now() - start > SLOW ? 'Slow' : 'Working';
}

/**
 * Shows how the API is doing. While it is down it is asked again, less and less often, so that a short
 * break does not stay on the page as "Down".
 *
 * @param {(word: ServiceWord) => void} show
 */
export async function watchApi(show) {
  let wait = FIRST_WAIT;
  const ask = async () => {
    // Nobody reads a hidden page. It is asked again as soon as somebody does.
    if (document.hidden) {
      document.addEventListener('visibilitychange', ask, { once: true });
      return;
    }
    const word = await checkApi();
    show(word);
    if (word !== 'Down') return;
    setTimeout(ask, wait);
    wait = Math.min(wait * 2, LONGEST_WAIT);
  };
  await ask();
}
