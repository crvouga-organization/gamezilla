import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { specWorkspace } from './spec-workspace';

const whole = {
  part: undefined,
  tags: undefined,
  bunArgs: [],
  testPaths: [],
  specPaths: [],
};

test('focused checks never remove sibling stubs, traces or the complete report', () => {
  const root = mkdtempSync(join(tmpdir(), 'spec-overlap-'));
  try {
    const all = specWorkspace(root, whole);
    const junit = join(all.report, 'junit.xml');
    writeFileSync(junit, 'complete');
    const focus = { ...whole, specPaths: ['a.feature'] };
    const first = specWorkspace(root, focus);
    mkdirSync(first.stubs);
    const file = join(first.stubs, 'a.test.ts');
    writeFileSync(file, 'running');
    for (const cli of [
      focus,
      { ...whole, testPaths: ['tests/example.test.ts'] },
      { ...whole, tags: '@focus' },
      { ...whole, bunArgs: ['--test-name-pattern', 'example'] },
    ]) {
      const second = specWorkspace(root, cli);
      expect(second.ownsReport).toBe(false);
      expect(second.report).not.toBe(first.report);
      expect(second.stubs).not.toBe(first.stubs);
      second.close();
      expect(readFileSync(file, 'utf8')).toBe('running');
    }
    first.close();
    expect(existsSync(file)).toBe(false);
    expect(readFileSync(junit, 'utf8')).toBe('complete');
    all.close();
  } finally {
    removeTree(root);
  }
});
test('whole parts keep stable report paths and competing publishers fail before clearing evidence', () => {
  const root = mkdtempSync(join(tmpdir(), 'spec-publish-'));
  const part = { ...whole, part: { index: 0 } };
  try {
    const first = specWorkspace(root, part);
    expect(first.report).toBe(join(root, '.cache', 'harness-report', 'part-0'));
    const marker = join(first.report, 'junit.xml');
    writeFileSync(marker, 'pending');
    expect(() => specWorkspace(root, part)).toThrow('Cannot reserve');
    specWorkspace(root, { ...whole, part: { index: 1 } }).close();
    expect(readFileSync(marker, 'utf8')).toBe('pending');
    first.close();
    const next = specWorkspace(root, part);
    expect(existsSync(marker)).toBe(false);
    first.close();
    expect(() => specWorkspace(root, part)).toThrow('Cannot reserve');
    next.close();
  } finally {
    removeTree(root);
  }
});

test('a second publisher can reserve the same part after a publisher exits without closing', () => {
  const root = mkdtempSync(join(tmpdir(), 'spec-interrupted-'));
  const cli = { ...whole, part: { index: 1 } };
  try {
    const child = spawnSync(
      'bun',
      [
        '--eval',
        `import { specWorkspace } from './spec-workspace';
        const held = specWorkspace(process.argv[1], ${JSON.stringify(cli)});
        process.stdout.write(held.report);
        process.exit(17);`,
        root,
      ],
      { cwd: import.meta.dir, encoding: 'utf8', timeout: 10_000 }
    );
    expect(child.status, child.stderr).toBe(17);
    const second = specWorkspace(root, cli);
    try {
      expect(second.report).toBe(child.stdout);
      expect(() => specWorkspace(root, cli)).toThrow('Cannot reserve');
    } finally {
      second.close();
    }
  } finally {
    removeTree(root);
  }
});
