import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTurboTasks } from './turbo-config';

const root = join(import.meta.dirname, '../../../..');
const SETUP_ACTION = './.github/actions/setup';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function fieldOf(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function at(value: unknown, path: readonly string[]): unknown {
  let current: unknown = value;
  for (const key of path) current = fieldOf(current, key);
  return current;
}

function arrayOf(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('expected an array');
  return value;
}

function stepsOf(job: unknown): unknown[] {
  const steps = at(job, ['steps']);
  return steps === undefined ? [] : arrayOf(steps);
}

function valuesOf(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null)
    throw new Error('expected an object');
  return Object.values(value);
}

function readYaml(relativePath: string): unknown {
  return Bun.YAML.parse(readFileSync(join(root, relativePath), 'utf8'));
}

function expectSetupCallers(name: string): void {
  const workflow = readYaml(`.github/workflows/${name}.yml`);
  for (const job of valuesOf(at(workflow, ['jobs']))) {
    const setupSteps = stepsOf(job).filter(
      (step) => at(step, ['uses']) === SETUP_ACTION
    );
    for (const step of setupSteps) {
      expect(at(step, ['with', 'product-identity-json']), name).toBe(
        '${{ vars.PRODUCT_IDENTITY_JSON }}'
      );
      if (
        name === 'deploy-web' ||
        name === 'verify-health' ||
        name === 'verify-live-journeys' ||
        name === 'verify-live-journey-diagnostics'
      )
        expect(at(step, ['with', 'product-identity-mode']), name).toBe(
          'configured'
        );
    }
  }
}

test('composite identity configuration travels through declared inputs (regression: composite-identity-input-scope)', () => {
  const setupText = readFileSync(
    join(root, '.github/actions/setup/action.yml'),
    'utf8'
  );
  expect(setupText).not.toContain('${{ vars.');
  expect(setupText).toContain(
    'REPOSITORY_IDENTITY_JSON: ${{ inputs.product-identity-json }}'
  );
  const setup = Bun.YAML.parse(setupText);
  expect(at(setup, ['inputs', 'product-identity-mode', 'default'])).toBe(
    'fixture'
  );
  const steps = arrayOf(at(setup, ['runs', 'steps']));
  const names = steps.map((step) => at(step, ['name']));
  expect(names.indexOf('Configure deployment identity')).toBeGreaterThan(
    names.indexOf('Inject public build identity')
  );
  const configuredStep = steps.find(
    (step) => at(step, ['name']) === 'Configure deployment identity'
  );
  expect(at(configuredStep, ['if'])).toBe(
    "inputs.product-identity-mode == 'configured'"
  );
  const configure = String(at(configuredStep, ['run']));
  expect(configure.indexOf('export TURBO_TEAM TURBO_API')).toBeGreaterThan(-1);
  expect(configure.indexOf('bun run identity:configure')).toBeGreaterThan(
    configure.indexOf('export TURBO_TEAM TURBO_API')
  );
  for (const name of [
    'verify-live-journeys',
    'verify-live-journey-diagnostics',
    'deploy-web',
    'verify-health',
  ]) {
    expectSetupCallers(name);
  }
});

test('configured builds check source spellings after identity materialization', () => {
  const tasks = readTurboTasks(root);
  expect(
    tasks['@product/release-gate-harness#configure:brand']?.dependsOn
  ).toContain('@product/release-gate-harness#configure:brand-policy');
  expect(
    tasks['@product/release-gate-harness#configure:brand-policy']?.dependsOn
  ).toContain('@product/release-gate-harness#configure:identity');
  expect(
    tasks['@product/release-gate-harness#configure:brand-policy']?.cache
  ).toBe(false);
});

test('model checks install the pinned solver', () => {
  expect(
    readFileSync(join(root, '.github/workflows/verify-unit-tests.yml'), 'utf8')
  ).toContain('java http:alloy http:apalache');
});
test('the focused Storybook diagnostic runs the selected states within the job budget', () => {
  const workflow = readYaml(
    '.github/workflows/verify-component-diagnostics.yml'
  );
  expect(
    at(workflow, [
      'on',
      'workflow_dispatch',
      'inputs',
      'storybook-pattern',
      'default',
    ])
  ).toBe('');
  const job = at(workflow, ['jobs', 'verify-nightly-storybook']);
  expect(at(job, ['timeout-minutes'])).toBe(45);
  expect(
    arrayOf(at(job, ['steps']))
      .map((step) => at(step, ['run']))
      .filter(Boolean)
  ).toContain('bun run storybook:test --grep "$STORYBOOK_PATTERN"');
});
