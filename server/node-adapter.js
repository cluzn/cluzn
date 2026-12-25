// Turns a Node request into a standard Request, and a standard Response back into a Node one.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {string} origin
 * @param {AbortSignal} signal
 */
function toRequest(req, origin, signal) {
  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    headers.append(req.rawHeaders[i], req.rawHeaders[i + 1]);
  }
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  // Joined as text: new URL('//elsewhere/x', origin) would let the caller choose the host.
  return new Request(origin + (req.url ?? '/'), {
    method,
    headers,
    signal,
    ...(hasBody && { body: /** @type {any} */ (Readable.toWeb(req)), duplex: 'half' }),
  });
}

/**
 * @param {(request: Request, from: { ip?: string }) => Promise<Response>} handle
 * @param {string} origin
 * @returns {import('node:http').RequestListener}
 */
export function toNodeListener(handle, origin) {
  return async (req, res) => {
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    try {
      const response = await handle(toRequest(req, origin, gone.signal), {
        ip: req.socket.remoteAddress,
      });
      res.statusCode = response.status;
      for (const [name, value] of response.headers) {
        if (name !== 'set-cookie') res.setHeader(name, value);
      }
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) res.setHeader('set-cookie', cookies);
      // An unread body would otherwise be taken for the start of the next request.
      if (!req.readableEnded && [408, 413].includes(response.status)) {
        res.setHeader('connection', 'close');
      }
      if (response.body) await pipeline(Readable.fromWeb(/** @type {any} */ (response.body)), res);
      else res.end();
    } catch (error) {
      if (gone.signal.aborted) return;
      console.error('Could not answer a request', error);
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  };
}
