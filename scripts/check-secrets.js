// Looks for secrets before they leave this computer. It says where and which kind, never the secret.
//
//   node scripts/check-secrets.js             what is about to be committed
//   node scripts/check-secrets.js --all       every file that git knows
//   node scripts/check-secrets.js --history   everything that was ever committed
//   node scripts/check-secrets.js --dist      the finished site
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { apiShape, migrationShape, workerShape } from '../server/env.js';
import { findSecrets, isSecretFile, secretValues } from './secrets.js';

const example = readFileSync('.env.example', 'utf8');
const own = existsSync('.env') ? secretValues(parseEnv(readFileSync('.env', 'utf8')), example) : {};
const mode = process.argv[2] ?? '--staged';

/** @param {...string} args */
function git(...args) {
  const { status, stdout, error } = spawnSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 2 ** 30,
  });
  if (status !== 0) throw error ?? new Error(`git ${args[0]} did not work`);
  return stdout;
}

/** The added lines of a patch, with their files. @param {string} patch */
function* added(patch) {
  let file = '';
  let commit = '';
  for (const line of patch.split('\n')) {
    if (line.startsWith('commit ')) commit = ` in ${line.slice(7, 14)}`;
    else if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('+')) yield { place: `${file}${commit}`, text: line.slice(1) };
  }
}

/** @type {Map<string, Set<string>>} */
const found = new Map();
/** @param {string} place @param {string} kind */
const report = (place, kind) => found.set(place, (found.get(place) ?? new Set()).add(kind));
/** @param {Iterable<{ place: string, text: string }>} pieces */
const look = (pieces) => {
  for (const { place, text } of pieces)
    for (const kind of findSecrets(text, own)) report(place, kind);
};

if (mode === '--staged') {
  const names = git('diff', '--cached', '--name-only', '--diff-filter=ACMR').split('\n');
  for (const name of names.filter(isSecretFile)) report(name, 'a file for secrets');
  look(added(git('diff', '--cached', '--no-color', '--no-ext-diff')));
} else if (mode === '--all') {
  for (const name of git('ls-files').split('\n').filter(Boolean)) {
    if (isSecretFile(name)) report(name, 'a file for secrets');
    else if (existsSync(name)) look([{ place: name, text: readFileSync(name, 'utf8') }]);
  }
} else if (mode === '--history') {
  look(added(git('log', '-p', '--all', '--no-color', '--no-ext-diff')));
  const names = new Set(git('log', '--all', '--name-only', '--format=').split('\n'));
  for (const name of [...names].filter(isSecretFile)) report(name, 'a file for secrets');
} else if (mode === '--dist') {
  const hidden = Object.keys({ ...apiShape, ...migrationShape, ...workerShape }).filter(
    (name) => !name.startsWith('VITE_'),
  );
  for (const entry of readdirSync('dist', { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const place = join(entry.parentPath, entry.name);
    const text = readFileSync(place, 'utf8');
    look([{ place, text }]);
    if (place.endsWith('.map') || /[#@] sourceMappingURL=(?!data:)/.test(text)) {
      report(place, 'a source map');
    }
    // The documentation may name a setting. A script has no reason to.
    if (!place.endsWith('.js')) continue;
    for (const name of hidden) {
      if (new RegExp(`(?<![\\w$])${name}(?![\\w$])`).test(text)) report(place, `the name ${name}`);
    }
  }
} else {
  throw new Error(`There is no ${mode}`);
}

for (const [place, kinds] of found) console.error(`${place}: ${[...kinds].join(', ')}`);
if (found.size > 0) {
  console.error(
    '\nThis looks like a secret. Take it out, and replace the secret if it was ever pushed.',
  );
  process.exitCode = 1;
} else console.log('No secrets found.');
