// The whole API. server/dev.js runs it locally and api/index.js runs it on Vercel.
import { apiShape, readEnv, reportEnv } from './env.js';
import { createRouter } from './router.js';
import { health } from './routes/health.js';

// A missing value is reported, not fatal: /api/health must be able to answer on a half-configured
// server. A route that needs a value checks for it itself.
const env = readEnv(apiShape);
reportEnv('API', env);

const router = createRouter();
router.route('GET', '/api/health', health(env.values));

export const { handle } = router;
