import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { requireRecord } from './checked-json';
import { stepsIn } from './workflow-shape';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

// regression: mise-cache-stall-consumes-verification-budget
test('fresh runners install pinned tools without the stalled tool archive', () => {
  const setupRoot = requireRecord(
    Bun.YAML.parse(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../../.github/actions/setup/action.yml'
        ),
        'utf8'
      )
    ),
    'setup action'
  );
  const setup = {
    steps: stepsIn(
      requireRecord(setupRoot['runs'], 'setup action runs'),
      'setup action'
    ),
  };
  const installs = setup.steps.filter((step) =>
    step.uses?.startsWith('jdx/mise-action@')
  );
  expect(installs).toHaveLength(1);
  const install = present(installs[0], 'installs[0]');
  expect(install.uses).toMatch(/^jdx\/mise-action@[a-f0-9]{40}$/);
  expect(install.with?.['install_args']).toBe(
    "${{ inputs.tools || '--include-lazy' }}"
  );
  expect(install.with?.['cache']).toContain("inputs.tools != ''");
  // regression: mise-cached-env-paths-unsupported
  expect(JSON.stringify(setup)).not.toContain('mise env --paths');
});

test.each([
  ['deploy.yml', 'release-promote'],
  ['release-integrity.yml', 'release-integrity'],
  ['indexes.yml', 'indexes'],
] as const)('%s installs frozen workspace dependencies for %s', (file, id) => {
  const workflow = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(REPO_ROOT, '.github/workflows', file), 'utf8')
    ),
    file
  );
  const jobs = requireRecord(workflow['jobs'], 'jobs');
  const steps = stepsIn(jobs[id], id);
  expect(
    steps.some(
      (step) => step.run === 'bun install --frozen-lockfile --ignore-scripts'
    )
  ).toBe(true);
  const tools = steps.find((step) => step.uses?.startsWith('jdx/mise-action@'));
  expect(tools?.with?.['cache_save_post']).toBe(true);
});
