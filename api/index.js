// The single function Vercel runs. vercel.json sends every /api address here.
import { handle } from '../server/app.js';

export default { fetch: handle };
