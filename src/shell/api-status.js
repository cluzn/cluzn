import { api } from '../lib/http.js';

const SLOW = 1500;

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
