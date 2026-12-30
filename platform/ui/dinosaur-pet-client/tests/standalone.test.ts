import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import ts from 'typescript';

test('all pet source imports stay within the package or the Solid adapter', () => {
  const root = resolve(import.meta.dirname, '../src');
  const files = new Bun.Glob('**/*.{ts,tsx}');
  const external = new Set(['solid-js', '@solidjs/web']);
  const leaks = [];
  for (const file of files.scanSync({ cwd: root })) {
    const path = resolve(root, file);
    const code = readFileSync(path, 'utf8');
    for (const { fileName } of ts.preProcessFile(code).importedFiles) {
      if (
        fileName.startsWith('.') &&
        resolve(dirname(path), fileName).startsWith(root + sep)
      )
        continue;
      if (
        (file.endsWith('.tsx') || file === 'settings.ts') &&
        external.has(fileName)
      )
        continue;
      leaks.push({ file, fileName });
    }
  }
  expect(leaks).toEqual([]);
});
