// The API starts a moment after the site, and again after every change of the server code. Vite answers
// 500 without a word in that time. With 503 and our own shape of an error the page tries again.

const ANSWER = JSON.stringify({
  error: { code: 'starting', message: 'The API is not running yet. Try again in a moment.' },
});

/** @param {{ on: Function }} proxy */
export function whileApiStarts(proxy) {
  proxy.on(
    'error',
    (/** @type {Error} */ _error, /** @type {unknown} */ _request, /** @type {any} */ response) => {
      // Without writeHead it is a socket, and after it the answer had already begun.
      if (!response?.writeHead || response.headersSent) return;
      response.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(ANSWER);
    },
  );
}
