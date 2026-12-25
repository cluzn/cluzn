// What a secret looks like. Used before every commit, for the whole history and for the finished site.

/** @type {Record<string, RegExp>} */
const FORMS = {
  'a private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\\nr'"+`]*[A-Za-z0-9+/=]{40}/,
  // The one that is left out is the example in our own test, which is in the history for good.
  'a database password':
    /postgres(?:ql)?:\/\/[^\s:'"`]+:(?!\/|pass%20word-123@)[^\s'"`@${}<>[\]]{12,}@/,
  'a Neon password': /\bnpg_[A-Za-z0-9]{10,}/,
  'a Neon API key': /\bnapi_[a-z0-9]{40,}/,
  'a GitHub token': /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,})/,
  'a live payment key': /\b[sr]k_live_[A-Za-z0-9]{16,}/,
  'an API key': /\bsk-[A-Za-z0-9_-]{32,}/,
  'an AWS key': /\bAKIA[0-9A-Z]{16}\b/,
  'a Runpod key': /\brpa_[A-Za-z0-9]{20,}/,
  // Hashes have the same form, so only next to a word that says what it is.
  'a 32 byte key':
    /(?:secret|private|priv_?key|field_?key|mnemonic|seed|password|_KEY)\w*['"\]]?\s*[:=(]\s*['"`]?(?:0x)?[0-9a-f]{64}\b/i,
  'a seed phrase':
    /(?:mnemonic|seed phrase|seed)\w*['"\]]?\s*[:=(]\s*['"`]?(?:[a-z]{3,8} ){11,23}[a-z]{3,8}['"`]/i,
};

/** Files that only ever hold secrets. .env.example is the list of names without values. */
const FILES =
  /(?:^|\/)(?:\.env(?!\.example$)[^/]*|[^/]+\.(?:pem|p12|pfx|keystore)|id_(?:rsa|ed25519|ecdsa))$/;

/** @param {string} path */
export const isSecretFile = (path) => FILES.test(path.replaceAll('\\', '/'));

/**
 * The kinds of secrets in a text. Never the secret itself, because this ends up on a screen or in a log.
 *
 * @param {string} text
 * @param {Record<string, string>} [own] the values in .env, by their name
 * @returns {string[]}
 */
export function findSecrets(text, own = {}) {
  const kinds = Object.entries(FORMS).flatMap(([kind, form]) => (form.test(text) ? [kind] : []));
  const names = Object.entries(own).flatMap(([name, value]) =>
    text.includes(value) ? [`the value of ${name}`] : [],
  );
  return [...kinds, ...names];
}

/** Settings whose value anybody may know. */
const OPEN = new Set([
  'RPC_URL_FALLBACK',
  'ADMIN_WALLETS',
  'AI_GATEWAY_URL',
  'OLLAMA_URL',
  'OLLAMA_MODEL',
  'COMPUTE_PROVIDER',
]);

/**
 * The values that must not appear anywhere. A database address is also looked for by its password alone.
 *
 * @param {Record<string, string | undefined>} env @param {string} example the text of .env.example
 */
export function secretValues(env, example) {
  /** @type {Record<string, string>} */
  const values = {};
  for (const [name, value = ''] of Object.entries(env)) {
    if (name.startsWith('VITE_') || OPEN.has(name)) continue;
    const parts = [value, URL.canParse(value) ? new URL(value).password : ''];
    for (const [i, part] of parts.entries()) {
      if (part.length >= 12 && !example.includes(part))
        values[i ? `${name} (password)` : name] = part;
    }
  }
  return values;
}
