// The pages of the documentation, in the order of the menu. The words are in the Markdown files next to
// this one.

/** @typedef {{ name: string, address: string }} DocsPage */

const NAMES = [
  'start',
  'borrow',
  'lend',
  'lines',
  'score',
  'compute',
  'mcp',
  'api',
  'contracts',
  'risks',
  'questions',
];

/** @type {DocsPage[]} */
export const DOCS_PAGES = NAMES.map((name) => ({
  name,
  address: name === 'start' ? '/docs' : `/docs/${name}`,
}));
