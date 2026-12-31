import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workflow } from '@platform/workspace-cli-harness/verify-workflow-fixture';
import { repositoryWorkspace } from '@platform/workspace-cli-harness/workspace-model';
import { workspace } from '@platform/workspace-cli-harness/workspace-tools';

// regression: nightly-rebrand-missing-conftest
test('the generated files workflow installs every CLI the suites it re-runs need', () => {
  const root = join(import.meta.dirname, '../../../..');
  const script = readFileSync(join(import.meta.dirname, 'verify-rebrand.ts'), {
    encoding: 'utf8',
  });
  const suites = [...script.matchAll(/\[\s*'((?:[a-z0-9-]+\/)+[a-z0-9-]+)',/g)]
    .map((match) => match[1] ?? '')
    .filter((dir) => repositoryWorkspace().byDir.has(dir));
  expect(suites).toContain('product/infrastructure/infra-server');
  const setup = workflow('verify-generated-files.yml').jobs[
    'generated'
  ]?.steps?.find((step) => step.uses === './.github/actions/setup');
  const rebrand = new Set(setup?.with?.['tools']?.split(' '));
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
    const needed = workspace.verification.tools[`${name}#test`] ?? [];
    expect(needed.filter((tool) => !rebrand.has(tool))).toEqual([]);
  }
});
