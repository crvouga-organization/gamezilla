import { afterEach, expect, test } from 'bun:test';
import * as nodeFs from 'node:fs';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type CacheFileFs,
  publishCacheFile,
} from '@platform/bun-test-solid-client/cache-file';
import { removeTree } from '@platform/fs-server/remove-tree';

import { createTransformCache } from '../scripts/transform-cache';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) removeTree(dir, { whenLocked: 'leave' });
});

function cacheDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'bun-test-solid-cache-'));
  dirs.push(dir);
  return dir;
}

function refusingRename(code: string): CacheFileFs {
  return {
    writeFileSync: nodeFs.writeFileSync,
    rmSync: nodeFs.rmSync,
    renameSync(from) {
      throw Object.assign(
        new Error(`${code}: operation not permitted, rename '${from}'`),
        { code }
      );
    },
  };
}

test('a cache miss publishes the entry and leaves no tmp file', () => {
  const dir = cacheDir();
  const file = join(dir, 'entry.js');
  publishCacheFile(nodeFs, file, `${file}.1.0.tmp`, 'export {};');
  expect(readFileSync(file, 'utf8')).toBe('export {};');
  expect(readdirSync(dir)).toEqual(['entry.js']);
});

for (const code of ['EPERM', 'EACCES', 'EBUSY'])
  test(`a cache miss outlasts an entry another worker holds (${code})`, () => {
    // regression: bun-test-solid-cache-windows-busy-rename
    const dir = cacheDir();
    const file = join(dir, 'entry.js');
    nodeFs.writeFileSync(file, 'export {};');
    expect(() =>
      publishCacheFile(
        refusingRename(code),
        file,
        `${file}.2.1.tmp`,
        'export {};'
      )
    ).not.toThrow();
    expect(readFileSync(file, 'utf8')).toBe('export {};');
    expect(readdirSync(dir)).toEqual(['entry.js']);
  });

test('any other rename failure still fails the miss, without a stray tmp file', () => {
  const dir = cacheDir();
  const file = join(dir, 'entry.js');
  expect(() =>
    publishCacheFile(
      refusingRename('ENOSPC'),
      file,
      `${file}.3.0.tmp`,
      'export {};'
    )
  ).toThrow('ENOSPC');
  expect(readdirSync(dir)).toEqual([]);
});

test('a failed write removes partial cache data without touching the previous entry', () => {
  const root = cacheDir();
  const file = join(root, 'entry.js');
  nodeFs.writeFileSync(file, 'working');
  const partial: CacheFileFs = {
    renameSync: nodeFs.renameSync,
    rmSync: nodeFs.rmSync,
    writeFileSync(path) {
      nodeFs.writeFileSync(path, 'incomplete');
      throw new Error('write failed');
    },
  };
  expect(() => publishCacheFile(partial, file, file + '.tmp', 'new')).toThrow(
    'write failed'
  );
  expect(readFileSync(file, 'utf8')).toBe('working');
  expect(readdirSync(root)).toEqual(['entry.js']);
});

test('a damaged transform is regenerated and only complete matching entries are reused', () => {
  const dir = cacheDir();
  let calls = 0;
  const transform = createTransformCache(
    (_path, source) => {
      calls++;
      return `export default "${source}";\n`;
    },
    'test',
    [],
    dir
  );
  const read = () => transform('screen.tsx', 'screen');
  const expected = read();
  expect(read()).toBe(expected);
  expect(calls).toBe(1);
  const path = join(dir, readdirSync(dir)[0] ?? '');
  const good = readFileSync(path, 'utf8');
  for (const damaged of [
    '\0'.repeat(good.length),
    '',
    good.slice(0, -2),
    good.replace('screen', 'broken'),
  ]) {
    nodeFs.writeFileSync(path, damaged);
    expect(read()).toBe(expected);
    expect(read()).toBe(expected);
  }
  expect(calls).toBe(5);
  expect(readdirSync(dir)).toHaveLength(1);
});

test('cache entries cannot be reused for a different input', () => {
  const dir = cacheDir();
  const transform = createTransformCache(
    (_path, source) => source,
    'test',
    [],
    dir
  );
  expect(transform('a.tsx', 'first')).toBe('first');
  const file = readdirSync(dir)[0] ?? '';
  expect(transform('b.tsx', 'second')).toBe('second');
  const otherFile = readdirSync(dir).find((name) => name !== file) ?? '';
  nodeFs.copyFileSync(join(dir, otherFile), join(dir, file));
  expect(transform('a.tsx', 'first')).toBe('first');
});
