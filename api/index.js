// The single function Vercel runs. vercel.json sends every /api address here.
import { handle } from '../server/app.js';

export default {
  /** @param {Request} request */
  fetch: (request) =>
    // Vercel writes this header itself and drops what a visitor sends under the same name.
    handle(request, { ip: request.headers.get('x-real-ip') }),
};
