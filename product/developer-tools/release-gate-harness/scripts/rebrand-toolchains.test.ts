import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deploymentTools } from '@platform/workspace-cli-harness/verify-plan-transfer';
import { repositoryWorkspace } from '@platform/workspace-cli-harness/workspace-model';

// regression: nightly-rebrand-missing-conftest
test('a shard running the rebrand installs every CLI the suites it re-runs need', () => {
  const root = join(import.meta.dirname, '../../../..');
  const script = readFileSync(join(import.meta.dirname, 'verify-rebrand.ts'), {
    encoding: 'utf8',
  });
  const suites = [...script.matchAll(/\[\s*'((?:[a-z0-9-]+\/)+[a-z0-9-]+)',/g)]
    .map((match) => match[1] ?? '')
    .filter((dir) => repositoryWorkspace().byDir.has(dir));
  expect(suites).toContain('product/infrastructure/infra-server');
  const rebrand = new Set(
    deploymentTools([
      { hit: false, taskId: '@product/release-gate-harness#verify:rebrand' },
    ]).split(' ')
  );
  for (const dir of suites) {
    const manifest: unknown = JSON.parse(
      readFileSync(join(root, dir, 'package.json'), 'utf8')
    );
    const name =
      typeof manifest === 'object' &&
      manifest !== null &&
      'name' in manifest &&
      typeof manifest.name === 'string'
        ? manifest.name
        : '';
    expect(name).toStartWith('@');
    const needed = deploymentTools([
      { hit: false, taskId: `${name}#test` },
    ]).split(' ');
    expect(needed.filter((tool) => !rebrand.has(tool))).toEqual([]);
  }
  expect(
    deploymentTools([
      { hit: true, taskId: '@product/release-gate-harness#verify:rebrand' },
    ])
  ).toBe('bun node');
});
