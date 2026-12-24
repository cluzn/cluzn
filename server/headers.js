// The security headers. docs/SECURITY.md says why each host is allowed.

const HOSTS = {
  connect: [
    // Robinhood Chain, testnet and mainnet
    'https://rpc.testnet.chain.robinhood.com',
    'https://rpc.mainnet.chain.robinhood.com',
    // Reown AppKit and WalletConnect
    'https://api.web3modal.org',
    'https://rpc.walletconnect.org',
    'wss://relay.walletconnect.org',
  ],
  image: ['https://api.web3modal.org'],
  frame: ['https://verify.walletconnect.org'],
};

/** @param {Record<string, string[]>} rules */
const policy = (rules) =>
  Object.entries(rules)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');

const SHARED = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
};

/** For everything under /api. An answer of the API is data and never a page. */
export const API_HEADERS = {
  ...SHARED,
  'content-security-policy': policy({
    'default-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
  }),
};

/** For the pages. vercel.json holds a copy, because Vercel cannot read this file; a test compares them. */
export const PAGE_HEADERS = {
  ...SHARED,
  'content-security-policy': policy({
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    // The wallet window writes its own style elements. Scripts never get this exception.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...HOSTS.image],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...HOSTS.connect],
    'frame-src': HOSTS.frame,
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  }),
};
