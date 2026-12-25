// Rules are listed one by one so that the whole policy can be read in this file.

/** @param {string} names @returns {Record<string, 'readonly'>} */
const readonly = (names) =>
  Object.fromEntries(names.split(/\s+/).map((name) => [name, /** @type {const} */ ('readonly')]));

const shared = readonly(`
  AbortController AbortSignal Blob DOMException Event EventTarget FormData Headers Request Response
  ReadableStream TextDecoder TextEncoder URL URLSearchParams atob btoa clearInterval clearTimeout console crypto
  fetch performance queueMicrotask setInterval setTimeout structuredClone
`);

const browser = readonly(`
  BroadcastChannel CustomEvent Element HTMLDialogElement WebGL2RenderingContext KeyboardEvent MouseEvent getComputedStyle getSelection HTMLElement HTMLCanvasElement Image IntersectionObserver
  MutationObserver Node PerformanceObserver ResizeObserver SVGElement cancelAnimationFrame document history localStorage
  location matchMedia navigator requestAnimationFrame sessionStorage window
`);

const node = readonly('Buffer process');

const commonjs = { ...readonly('require __dirname __filename'), module: 'writable' };

const noHtmlStrings =
  'Build nodes with h() from src/lib/dom.js. HTML strings are how scripts get in.';
const noCodeStrings = 'Never run text as code.';

// Matches both element.name and element['name'], so the bracket form is not a way around the rule.
const member = (/** @type {string} */ name) =>
  `MemberExpression:matches([property.name='${name}'], [property.value='${name}'])`;

export default [
  {
    ignores: [
      'dist/',
      'cache/',
      'artifacts/',
      'playwright-report/',
      'test-results/',
      'contracts/',
      'abi/',
    ],
  },
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2025, sourceType: 'module', globals: { ...shared, ...node } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'all' }],
      'no-undef': 'error',
      eqeqeq: 'error',
      'prefer-const': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
      'no-var': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    files: ['src/**/*.js'],
    // No Node globals here: reading process.env in browser code should fail the check.
    languageOptions: { globals: { ...shared, ...browser, process: 'off', Buffer: 'off' } },
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: member('innerHTML'), message: noHtmlStrings },
        { selector: member('outerHTML'), message: noHtmlStrings },
        { selector: member('insertAdjacentHTML'), message: noHtmlStrings },
        { selector: "CallExpression[callee.name='eval']", message: noCodeStrings },
        { selector: `CallExpression > ${member('eval')}.callee`, message: noCodeStrings },
        { selector: "NewExpression[callee.name='Function']", message: noCodeStrings },
        { selector: "CallExpression[callee.name='Function']", message: noCodeStrings },
      ],
    },
  },
  {
    // Browser tests hand functions over to the page.
    files: ['test/{unit,e2e,speed}/**/*.js'],
    languageOptions: { globals: { ...shared, ...browser, ...node } },
  },
  {
    // Delivered finished, in a compact style of their own. Only checked for names that do not exist.
    files: ['**/*.cjs'],
    languageOptions: {
      ecmaVersion: 2025,
      sourceType: 'commonjs',
      globals: { ...shared, ...node, ...commonjs },
    },
    rules: { 'no-undef': 'error' },
  },
];
