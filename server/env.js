// Checks the environment once, at start. Only names and rules are ever printed, never values.
import { z } from 'zod';

const secret = z.string().regex(/^[0-9a-f]{64}$/i, 'must be 64 hex characters');
const database = z.string().regex(/^postgres(ql)?:\/\/\S+$/, 'must be a postgres:// address');
/** The API and the worker never run as the owner, who could drop every table. */
const appDatabase = z
  .string()
  .regex(
    /^postgres(ql)?:\/\/cluzn_app:\S+$/,
    'must be the postgres:// address of the role cluzn_app',
  );
const web = z.url({ protocol: /^https?$/, error: 'must start with http:// or https://' });

/** @param {string} text */
const toList = (text) =>
  text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const wallets = z
  .string()
  .transform(toList)
  .pipe(
    z
      .array(z.string().regex(/^0x[0-9a-f]{40}$/, 'must be lower case addresses, comma separated'))
      .min(1, 'must hold at least one address'),
  );

export const apiShape = {
  VITE_CHAIN: z.enum(['testnet', 'mainnet'], { error: 'must be testnet or mainnet' }),
  VITE_SITE_URL: web,
  DATABASE_URL: appDatabase,
  SESSION_SECRET: secret,
  FIELD_KEY: secret,
  RPC_URL: web,
  RPC_URL_FALLBACK: web.optional(),
  AI_GATEWAY_URL: web,
  AI_GATEWAY_SECRET: secret,
  ADMIN_WALLETS: wallets,
};

export const migrationShape = { DATABASE_URL_OWNER: database };

export const workerShape = {
  VITE_CHAIN: apiShape.VITE_CHAIN,
  DATABASE_URL: appDatabase,
  FIELD_KEY: secret,
  RPC_URL: web,
  RPC_URL_FALLBACK: web.optional(),
  AI_GATEWAY_SECRET: secret,
  OLLAMA_URL: web,
  OLLAMA_MODEL: z.string(),
  // May be empty: then the worker signs nothing, and says so when it starts.
  OPERATOR_PRIVATE_KEY: z
    .string()
    .regex(/^0x[0-9a-f]{64}$/i, 'must be 0x and 64 hex characters')
    .optional(),
  COMPUTE_PROVIDER: z.enum(['manual', 'runpod', 'vast'], {
    error: 'must be manual, runpod or vast',
  }),
  COMPUTE_API_KEY: z.string().optional(),
};

/**
 * @template {Record<string, z.ZodType>} S
 * @param {S} shape
 * @param {Record<string, string | undefined>} [source]
 * @returns {{ values: { [K in keyof S]?: z.output<S[K]> }, missing: string[], invalid: string[] }}
 */
export function readEnv(shape, source = process.env) {
  /** @type {Record<string, unknown>} */
  const values = {};
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const invalid = [];
  for (const [name, rule] of Object.entries(shape)) {
    // An empty line in .env means the same as no line.
    const raw = source[name]?.trim() || undefined;
    const result = rule.safeParse(raw);
    if (result.success) values[name] = result.data;
    else if (raw === undefined) missing.push(name);
    else invalid.push(`${name} ${result.error.issues[0].message}`);
  }
  return { values: /** @type {any} */ (values), missing, invalid };
}

/**
 * @param {string} part who needs these values, for example "API"
 * @param {{ missing: string[], invalid: string[] }} result
 * @param {(line: string) => void} [print]
 * @returns {boolean} true when nothing is wrong
 */
export function reportEnv(part, { missing, invalid }, print = console.warn) {
  for (const name of missing) print(`${part}: ${name} is missing`);
  for (const problem of invalid) print(`${part}: ${problem}`);
  return missing.length === 0 && invalid.length === 0;
}
