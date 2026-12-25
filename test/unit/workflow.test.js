import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FOLDER = '.github/workflows';
const files = readdirSync(FOLDER).map((name) => readFileSync(`${FOLDER}/${name}`, 'utf8'));

describe('the workflows', () => {
  it('use every action by its commit, never by a tag that can be moved', () => {
    for (const text of files) {
      const used = [...text.matchAll(/uses:\s*(\S+)/g)].map(([, name]) => name);
      expect(used.length).toBeGreaterThan(0);
      for (const name of used) expect(name).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
    }
  });

  it('may only read, and never run for a stranger with our secrets', () => {
    for (const text of files) {
      expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(text.match(/permissions:/g)).toHaveLength(1);
      expect(text).not.toMatch(/: write|pull_request_target|workflow_run/);
      // What a visitor of the repository can choose must not become a part of a command.
      expect(text).not.toMatch(/github\.(event|head_ref)/);
    }
  });
});
