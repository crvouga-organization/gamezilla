import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CONTEXT = join(import.meta.dirname, '../..');
const CORE = '@platform/factory-shared';

function workspaceDependencies(pkg: string): readonly string[] {
  const manifest: unknown = JSON.parse(
    readFileSync(join(CONTEXT, pkg, 'package.json'), 'utf8')
  );
  const fields = ['dependencies', 'devDependencies'].flatMap((field) => {
    const value =
      typeof manifest === 'object' && manifest !== null && field in manifest
        ? Object.entries(manifest).find(([key]) => key === field)?.[1]
        : undefined;
    return typeof value === 'object' && value !== null
      ? Object.keys(value)
      : [];
  });
  return fields
    .filter((name) => name.startsWith('@platform/factory-'))
    .toSorted();
}

function packages(): readonly string[] {
  return [...new Bun.Glob('*/package.json').scanSync({ cwd: CONTEXT })]
    .map((file) => file.replaceAll('\\', '/').split('/')[0] ?? '')
    .toSorted();
}

test('the core depends on no other package, and each adapter only on the core', () => {
  const all = packages();
  const adapters = all.filter((pkg) => pkg.startsWith('factory-adapter-'));
  expect(adapters.length).toBeGreaterThan(0);
  expect(workspaceDependencies('factory-shared')).toEqual([]);
  for (const adapter of adapters)
    expect({ adapter, needs: workspaceDependencies(adapter) }).toEqual({
      adapter,
      needs: [CORE],
    });
});

test('only this package chooses adapters', () => {
  const choosers = packages().filter((pkg) =>
    workspaceDependencies(pkg).some((name) => name.includes('factory-adapter-'))
  );
  expect(choosers).toEqual(['factory-server']);
});
