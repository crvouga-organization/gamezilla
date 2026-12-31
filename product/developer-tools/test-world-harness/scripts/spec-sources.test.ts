import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { quintBindingPaths, readSpecSource, specWorkers } from './spec-sources';

test('a stack-serial package runs one scenario at a time only on a stack', () => {
  const serial = { stackSerial: true };
  expect(specWorkers({ HARNESS_MODE: 'stack' }, serial, 4)).toBe(1);
  expect(specWorkers({}, serial, 4)).toBe(4);
  expect(specWorkers({ HARNESS_MODE: 'real' }, serial, 4)).toBe(4);
  expect(specWorkers({ HARNESS_MODE: 'stack' }, {}, 4)).toBe(4);
});

test('Quint preparation loads only binding files in a stable order, including nested inputs', () => {
  const root = mkdtempSync(join(tmpdir(), 'quint-sources-'));
  try {
    const dir = join(root, 'tests/quint');
    mkdirSync(join(dir, 'cases'), { recursive: true });
    const last = join(dir, 'z.binding.ts');
    const first = join(dir, 'cases', 'a.binding.ts');
    writeFileSync(last, 'second');
    writeFileSync(first, 'first');
    writeFileSync(join(dir, 'ignored.test.ts'), 'not a binding');
    const paths = quintBindingPaths(root);
    expect(paths).toEqual([first, last]);
    expect(paths.map(readSpecSource)).toEqual(['first', 'second']);
  } finally {
    removeTree(root);
  }
});
