// Runs after `npm install` and tells git to use .githooks. Where there is no repository, nothing happens.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.git')) {
  const { status } = spawnSync('git', ['config', 'core.hooksPath', '.githooks']);
  if (status !== 0) console.warn('The check for keys before each commit could not be switched on.');
}
