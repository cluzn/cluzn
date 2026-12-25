// The whole API. server/dev.js runs it locally and api/index.js runs it on Vercel.
import { randomBytes } from 'node:crypto';
import { isDeployed } from '../src/config/addresses.js';
import { selectChain } from '../src/config/chain.js';
import { createGateway } from './ai/gateway.js';
import { createChainClient, createChainReader } from './chain.js';
import { createApp } from './create-app.js';
import { createDb } from './db.js';
import { apiShape, readEnv, reportEnv } from './env.js';
import { HttpError } from './errors.js';
import { createFieldCrypto } from './field-crypto.js';
import { createProfileReader } from './profile.js';

const notConfigured = async () => {
  throw new HttpError(503, 'not_configured', 'This server has no database yet.');
};

/** @param {Record<string, string | undefined>} source */
function appFromEnvironment(source) {
  // A missing value is reported, not fatal: /api/health must be able to answer on a half-configured
  // server.
  const env = readEnv(apiShape, source);
  reportEnv('API', env);
  const { values } = env;
  const chain = selectChain(values.VITE_CHAIN);
  const urls = [values.RPC_URL, values.RPC_URL_FALLBACK].filter((url) => url !== undefined);
  // Previews on Vercel have addresses of their own.
  const previews = [source.VERCEL_URL, source.VERCEL_BRANCH_URL]
    .filter(Boolean)
    .map((host) => `https://${host}`);
  return createApp({
    services: {
      db: values.DATABASE_URL
        ? createDb(values.DATABASE_URL)
        : { sql: notConfigured, tx: notConfigured },
      chain,
      reader: createChainReader({ chain, urls }),
      client: createChainClient({ chain, urls, batch: true }),
      deployed: isDeployed(chain.id),
      readProfile: createProfileReader(),
      operators: values.ADMIN_WALLETS ?? [],
      crypto: values.FIELD_KEY ? createFieldCrypto(values.FIELD_KEY) : null,
      gateway:
        values.AI_GATEWAY_URL && values.AI_GATEWAY_SECRET
          ? createGateway({ url: values.AI_GATEWAY_URL, secret: values.AI_GATEWAY_SECRET })
          : null,
    },
    origins: [...(values.VITE_SITE_URL ? [new URL(values.VITE_SITE_URL).origin] : []), ...previews],
    // Good enough on one computer. On Vercel every instance would count with its own secret, and the
    // limits would not hold.
    ipSecret:
      values.SESSION_SECRET ?? (source.VERCEL ? undefined : randomBytes(32).toString('hex')),
    secure: Boolean(source.VERCEL) || !values.VITE_SITE_URL?.startsWith('http://'),
  });
}

export const { handle } = appFromEnvironment(process.env);
