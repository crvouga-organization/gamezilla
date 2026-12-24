import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isString, objectOf, optional, recordOf } from './checked-shape';
import { listFiles, REPO_ROOT, readChecked } from './lint-package-inputs';
import { sourceImports } from './source-imports';

const directory = 'platform/build/workspace-cli-harness';

function productDependency(specifier: string): boolean {
  return (
    specifier.startsWith('@libs/') &&
    !/^@libs\/srp-lint-harness-ts(?:\/|$)/.test(specifier)
  );
}

test('workspace tooling has no product dependencies in its manifest or source', () => {
  const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');
  const dependencyMap = optional(recordOf(isString));
  const manifest = readChecked(
    directory + '/package.json',
    objectOf({
      dependencies: dependencyMap,
      devDependencies: dependencyMap,
      optionalDependencies: dependencyMap,
      peerDependencies: dependencyMap,
    })
  );
  const dependencies = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.optionalDependencies,
    ...manifest.peerDependencies,
  };
  expect(Object.keys(dependencies).filter(productDependency)).toEqual([]);
  const files = listFiles(['--', directory]);
  if (!files?.length) throw new Error('No workspace tooling sources found');
  const violations: string[] = [];
  for (const file of files) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    for (const { specifier } of sourceImports(read(file), file))
      if (productDependency(specifier))
        violations.push(file + ' imports ' + specifier);
  }
  expect(violations).toEqual([]);
}, 30000);
