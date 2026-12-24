// Where the browser reads the chain: the public address first, and a second one when that fails. Both
// hosts are on the list in server/headers.js. No other host can be reached from the pages.
import { fallback, http } from 'viem';

const OPTIONS = { timeout: 8_000, retryCount: 1 };

/** The second address belongs to Reown and needs our project id, which is public.
 * @param {import('viem').Chain} chain @param {string} [projectId] */
export function transportFor({ id, rpcUrls }, projectId = import.meta.env?.VITE_REOWN_PROJECT_ID) {
  // Only the first address of the chain: viem lists others that we know nothing about.
  const urls = [rpcUrls.default.http[0]];
  if (projectId) {
    const query = new URLSearchParams({ chainId: `eip155:${id}`, projectId });
    urls.push(`https://rpc.walletconnect.org/v1/?${query}`);
  }
  return fallback(
    urls.map((url) => http(url, OPTIONS)),
    { retryCount: 0 },
  );
}
