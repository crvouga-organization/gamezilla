import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import ts from 'typescript';
import { createDisplayLoader, loadDisplay } from '../src/renderer';

test('a host can defer and retry the same 3D code as the standalone loader', async () => {
  let attempts = 0;
  const load = createDisplayLoader((download) => ({
    async load() {
      attempts++;
      if (attempts === 1) throw new Error('Offline');
      return download();
    },
  }));
  expect(attempts).toBe(0);
  await expect(load()).rejects.toThrow('Offline');
  const retry = await load();
  const standalone = await loadDisplay();
  expect(retry.display).toBe(standalone.display);
  expect(retry.thumbnail).toBe(standalone.thumbnail);
  expect(attempts).toBe(2);
});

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
