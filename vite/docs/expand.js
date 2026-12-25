// Fills in what the Markdown files leave open: the address of the site, the contracts, and the examples,
// which are files in examples/ that the tests run.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findAddress } from '../../src/config/addresses.js';
import { CONTRACT_JOBS } from '../../src/config/contract-jobs.js';
import { findDeployment } from '../../src/config/deployment.js';

/** The address that stands in the examples, so that each one also runs on this computer as it is. */
export const EXAMPLE_SITE = 'http://localhost:5173';

/**
 * @typedef {object} Place
 * @property {string} root folder of the project
 * @property {string} site address of the site, without a slash at the end
 * @property {import('viem').Chain} chain
 */

/** @param {string} markdown @param {Place} place */
export function expandDocs(markdown, { root, site, chain }) {
  const read = (/** @type {string} */ name) =>
    readFileSync(join(root, 'examples', name), 'utf8')
      .replaceAll('\r\n', '\n')
      .replaceAll(EXAMPLE_SITE, site)
      .trimEnd();
  const explorer = chain.blockExplorers?.default.url.replace(/\/$/, '');
  /** @param {string | null | undefined} address */
  const link = (address) =>
    address ? `[\`${address}\`](${explorer}/address/${address})` : 'Not deployed yet';
  const deployment = findDeployment(chain.id);
  const block = (/** @type {string} */ title, /** @type {string} */ text) =>
    `\`\`\`json title="${title}"\n${text}\n\`\`\``;

  /** @type {Record<string, (value: string) => string>} */
  const fill = {
    site: () => site,
    network: () => chain.name,
    admin: () => link(deployment?.admin),
    scoreAdmin: () => link(deployment?.scoreAdmin),
    guardian: () => link(deployment?.guardian),
    usdg: () => link(findAddress('usdg', chain.id)),
    contracts: () =>
      [
        '| Contract | What it does | Address |',
        '| --- | --- | --- |',
        ...CONTRACT_JOBS.map(
          ([name, job]) => `| \`${name}\` | ${job} | ${link(findAddress(name, chain.id))} |`,
        ),
      ].join('\n'),
    function: (name) =>
      [
        block('Request', JSON.stringify(JSON.parse(read('requests.json'))[name])),
        block('Answer', read(`answers/${name}.json`)),
      ].join('\n\n'),
  };

  return markdown
    .replaceAll('\r\n', '\n')
    .replace(/\{\{(\w+)(?:: ([\w.-]+))?\}\}/g, (all, name, value) => {
      if (!Object.hasOwn(fill, name)) throw new Error(`The docs ask for something unknown: ${all}`);
      return fill[name](value);
    })
    .replace(
      /^```(\w+) file=([\w.-]+)\n```$/gm,
      (_all, language, name) => `\`\`\`${language}\n${read(name)}\n\`\`\``,
    );
}
