import { afterEach, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { pruneTurboCache } from './prune-turbo-cache';

const ROOT = join(import.meta.dirname, '../../../..');
const SCRIPT = join(import.meta.dirname, 'prune-turbo-cache.ts');
const opened: string[] = [];
afterEach(() => {
  for (const directory of opened.splice(0))
    removeTree(directory, { whenLocked: 'leave' });
});

function savedResults(files: readonly string[], asked: readonly unknown[][]) {
  const directory = mkdtempSync(join(tmpdir(), 'prune-turbo-cache-'));
  opened.push(directory);
  const runs = join(directory, 'runs');
  const cache = join(directory, 'cache');
  mkdirSync(runs);
  mkdirSync(cache);
  for (const name of files) writeFileSync(join(cache, name), '');
  for (const [index, tasks] of asked.entries())
    writeFileSync(join(runs, `${index}.json`), JSON.stringify({ tasks }));
  return { runs, cache, left: () => readdirSync(cache).toSorted() };
}

const FILES = [
  'aaaa1111-meta.json',
  'aaaa1111.tar.zst',
  'bbbb2222-manifest.json',
  'bbbb2222.tar.zst',
  'cccc3333.tar.zst',
  'lingui-extract',
];

// regression: saved-check-results-only-ever-grow
test('results of earlier revisions are dropped and every result a run asked for stays', () => {
  const saved = savedResults(FILES, [
    [{ hash: 'aaaa1111' }, { hash: 'dddd4444' }],
    [{ hash: 'cccc3333' }],
  ]);
  expect(pruneTurboCache(saved)).toBe(2);
  expect(saved.left()).toEqual([
    'aaaa1111-meta.json',
    'aaaa1111.tar.zst',
    'cccc3333.tar.zst',
    'lingui-extract',
  ]);
});

test('a run that recorded nothing leaves every result in place', () => {
  for (const asked of [[], [[]], [[{ hash: null }, 'task']]]) {
    const saved = savedResults(FILES, asked);
    expect(pruneTurboCache(saved)).toBe(0);
    expect(saved.left()).toEqual(FILES);
  }
  const missing = join(tmpdir(), 'prune-turbo-cache-missing');
  expect(pruneTurboCache({ runs: missing, cache: missing })).toBe(0);
});

test('the command reports how many files it dropped and clears the record it read', () => {
  const saved = savedResults(FILES, [[{ hash: 'cccc3333' }]]);
  const run = Bun.spawnSync(
    [process.execPath, SCRIPT, saved.runs, saved.cache],
    { cwd: ROOT }
  );
  expect(run.stdout.toString()).toBe('4\n');
  expect(saved.left()).toEqual(['cccc3333.tar.zst', 'lingui-extract']);
  expect(existsSync(saved.runs)).toBe(false);
});

test('a hosted check records its run, so its results can be told from older ones', () => {
  const task = readFileSync(join(ROOT, 'mise-tasks/verify-source'), 'utf8');
  expect(task).toContain('rm -rf .turbo/runs');
  expect(task).toContain('record=(--summarize=true)');
});
