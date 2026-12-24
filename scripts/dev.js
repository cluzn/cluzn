// Starts the site and the API together, and stops both when either one stops.
import { spawn, spawnSync } from 'node:child_process';

const commands = [
  ['node_modules/vite/bin/vite.js'],
  ['--watch', '--watch-preserve-output', 'server/dev.js'],
];
const children = commands.map((args) => spawn(process.execPath, args, { stdio: 'inherit' }));

let stopping = false;
/** @param {number} code */
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    // Windows does not stop the process that --watch started when its parent ends.
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else child.kill();
  }
  process.exitCode = code;
}

for (const child of children) child.on('exit', (code) => stopAll(code ?? 0));
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
