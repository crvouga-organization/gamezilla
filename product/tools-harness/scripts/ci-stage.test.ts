import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import {
  arrayOf,
  checked,
  type GuardedType,
  isAny,
  isString,
  objectOf,
  optional,
  recordOf,
} from './checked-shape';
import {
  ciStageTasks,
  deploymentTasks,
  isBlockingCiTask,
  PR_TASKS,
} from './ci-stage';
import { MAIN_VERIFY_TASKS, RELEASE_JOURNEY_TASKS } from './turbo-ci-run';
import { readTurboTasks } from './turbo-config';

const workflowShape = objectOf({
  env: recordOf(isAny),
  jobs: recordOf(
    objectOf({
      steps: arrayOf(
        objectOf({
          uses: optional(isString),
          if: optional(isString),
          run: optional(isString),
          with: optional(recordOf(isAny)),
        })
      ),
    })
  ),
});

type Workflow = GuardedType<typeof workflowShape>;

function verifyWorkflow(file = 'verify-full.yml'): Workflow {
  return checked(
    workflowShape,
    Bun.YAML.parse(
      readFileSync(
        join(import.meta.dirname, '../../../.github/workflows', file),
        'utf8'
      )
    ),
    file
  );
}

test('nightly and local verification retain the complete catalog', () => {
  for (const stage of ['nightly', undefined, ''])
    expect(ciStageTasks(MAIN_VERIFY_TASKS, stage)).toEqual(MAIN_VERIFY_TASKS);
});

// regression: nightly-storybook-runs-twice
test('the full visual matrix owns browser execution and the gate retains story coverage', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'nightly', true);
  expect(tasks).toEqual([
    ...ciStageTasks(MAIN_VERIFY_TASKS, 'release'),
    '@platform/ui-harness#storybook:coverage',
  ]);
  expect(verifyWorkflow().env['VERIFY_NIGHTLY_VISUAL_MATRIX']).toBe(
    '${{ inputs.visual-matrix }}'
  );
});

// regression: storybook-planned-without-renderer
test('planning selects the renderer whenever the plan holds tasks that hash it', () => {
  const turbo = readTurboTasks();
  const hashesRenderer = (stage: string, visualMatrix: boolean) =>
    ciStageTasks(MAIN_VERIFY_TASKS, stage, visualMatrix).some((task) =>
      turbo[task]?.env?.includes('BUN_CHROME_PATH')
    );
  expect([
    hashesRenderer('release', false),
    hashesRenderer('nightly', true),
    hashesRenderer('nightly', false),
  ]).toEqual([false, false, true]);

  const steps = present(
    verifyWorkflow().jobs['verify-start'],
    'verify-start job'
  ).steps;
  const renderer = steps.findIndex(
    (step) =>
      step.uses === './.github/actions/visual-renderer' &&
      step.if ===
        "env.VERIFY_CI_STAGE == 'nightly' && env.VERIFY_NIGHTLY_VISUAL_MATRIX != 'true'"
  );
  expect(renderer).toBeGreaterThanOrEqual(0);
  expect(
    steps.findIndex((step) => step.run?.includes('scripts/verify-plan.ts'))
  ).toBeGreaterThan(renderer);
});

test('a pull request runs only the tasks that cannot wait for Release', () => {
  const pr = ciStageTasks(MAIN_VERIFY_TASKS, 'pr');
  expect([...pr].sort()).toEqual([...PR_TASKS].sort());
  expect(pr).toEqual([
    '@product/tools-harness#verify:root-lint',
    '@product/tools-harness#ci:syncpack',
    '@product/tools-harness#ci:workspace-lifecycle',
    '@product/tools-harness#ci:cache-hygiene',
    '@product/tools-harness#ci:package-names',
    '@product/tools-harness#ci:technology-footprint',
    '@product/tools-harness#ci:conformance',
    'tc',
    'lint',
    'test',
    'test:unit:1',
    'test:unit:2',
    '@apps/product#verify:worker-retirement',
    '@apps/product#verify:bundle-budget',
    '@apps/product#verify:worker-bundle',
    '@product/runtime-server#verify:schema-evolution',
    '@product/tools-harness#verify:actionlint',
    '@product/tools-harness#verify:secrets',
    '@product/tools-harness#verify:workflow-security',
    '@product/tools-harness#verify:holdouts',
  ]);
  for (const task of PR_TASKS) expect(MAIN_VERIFY_TASKS).toContain(task);
});

test('Release preserves irreversible-change and security safeguards before it deploys', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of [
    'tc',
    'lint',
    'test',
    '@product/tools-harness#verify:secrets',
    '@product/tools-harness#verify:workflow-security',
    '@product/tools-harness#verify:holdouts',
    '@product/runtime-server#verify:schema-evolution',
    '@apps/product#verify:worker-bundle',
  ])
    expect(tasks).toContain(task);
  for (const task of [
    '@product/permissions-harness#test',
    '@platform/db-migrate-shared#test',
    '@platform/auth-harness#test',
  ])
    expect(isBlockingCiTask(task, tasks)).toBe(true);
});

// regression: consistency-gates-nightly-only
test('Release holds main to the catalog, spec language and chart ownership gates', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of [
    '@product/tools-harness#ci:i18n',
    '@product/tools-harness#ci:specs',
  ]) {
    expect(tasks).toContain(task);
    expect(isBlockingCiTask(task, tasks)).toBe(true);
  }
});

// regression: pr-gate-narrower-than-nightly
test('Release retains integration and safety checks while Nightly exercises the Storybook corpus', () => {
  const nightly = ciStageTasks(MAIN_VERIFY_TASKS, 'nightly');
  const release = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  const stories = nightly.filter((task) =>
    task.startsWith('@platform/ui-harness#ci:storybook:')
  );
  expect(stories.length).toBeGreaterThan(0);
  expect(release).toEqual(nightly.filter((task) => !stories.includes(task)));
  for (const task of [
    '@product/tools-harness#verify:brand-policy',
    '@product/tools-harness#verify:rebrand',
    '@product/tools-harness#ci:cache-hygiene',
    '@apps/product-api#test',
    '@product/billing-harness#test',
    '@platform/ui-harness#test',
    '@product/runtime-client#test',
    '@product/infra-server#test',
    '@product/tools-harness#test',
    '@product/sokoban-harness#test:spec:0',
    '@product/light-cycles-harness#test:spec:0',
    '@product/games-harness#test:contract:0',
  ])
    expect(isBlockingCiTask(task, release)).toBe(true);
});

// regression: pr-gate-narrower-than-nightly
test('gate shards install every toolchain the gate catalog needs', () => {
  const setup = present(
    verifyWorkflow('verify-pr.yml').jobs['verify-shards'],
    "verifyWorkflow('verify-pr.yml').jobs['verify-shards']"
  ).steps.find((step) => step.uses === './.github/actions/setup');
  expect(setup?.with?.['tools']).toBe(
    "${{ steps.scope.outputs.docs == 'true' && 'bun gitleaks' || (steps.scope.outputs.infra == 'true' && 'bun node gitleaks actionlint zizmor ast-grep opentofu conftest' || 'bun node gitleaks actionlint zizmor ast-grep') }}"
  );
  expect(
    readFileSync(
      join(import.meta.dirname, '../../../.github/workflows/verify-pr.yml'),
      'utf8'
    )
  ).toContain('product/tools-harness/scripts/verify-pr-preflight.ts');
  const full = verifyWorkflow().jobs;
  expect(
    present(full['verify-shards'], "full['verify-shards']").steps.find(
      (step) => step.uses === './.github/actions/setup'
    )?.with?.['tools']
  ).toBe("${{ steps.tools.outputs.install || '' }}");
  expect(
    present(full['verify-end'], "full['verify-end']").steps.find(
      (step) => step.uses === './.github/actions/setup'
    )?.with?.['tools']
  ).toContain('needs.verify-start.outputs.consumers');
});

test('a misspelled stage cannot silently remove verification', () => {
  expect(() => ciStageTasks(MAIN_VERIFY_TASKS, 'relese')).toThrow(
    'Unknown CI stage'
  );
});

// regression: release-schema-compared-to-itself
test('Release compares schema evolution against the pre-push commit', () => {
  expect(verifyWorkflow().env['PR_BASE']).toBe(
    "${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || format('{0}^', github.sha) }}"
  );
});

// regression: pr-omitted-release-journeys
test('Release enforces the production-build journeys before it deploys', () => {
  const release = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of RELEASE_JOURNEY_TASKS) {
    expect(release).toContain(task);
    expect(isBlockingCiTask(task, release)).toBe(true);
  }
  expect(new Set(release).size).toBe(release.length);
});

test('only a pull request runs the narrow selection; a dispatch, Release and nightly run the catalog', () => {
  expect(verifyWorkflow('verify-pr.yml').env['VERIFY_CI_STAGE']).toBe('pr');
  expect(verifyWorkflow().env['VERIFY_CI_STAGE']).toBe(
    "${{ inputs.profile == 'nightly' && 'nightly' || 'release' }}"
  );
});

test('each stage keeps its selection as the catalog grows and changes order', () => {
  assertProperty(
    'ci-stage-whole-catalog',
    fc.property(
      fc.shuffledSubarray([...MAIN_VERIFY_TASKS, 'future:verification']),
      fc.constantFrom('pr', 'release', 'nightly', undefined, ''),
      (catalog, stage) => {
        const selected = ciStageTasks(catalog, stage);
        if (stage === 'release')
          return expect(selected).toEqual(
            catalog.filter(
              (task) =>
                !task.startsWith('@platform/ui-harness#ci:storybook:')
            )
          );
        if (stage !== 'pr') return expect(selected).toEqual(catalog);
        expect(selected).toEqual(
          catalog.filter((task) => PR_TASKS.includes(task))
        );
        expect(selected).not.toContain('future:verification');
      }
    )
  );
});

test('the deployment verifies production bundles, billing, migrations, security and every critical journey', () => {
  const tasks = deploymentTasks(MAIN_VERIFY_TASKS);
  for (const task of [
    '@apps/product#test:release-journeys:critical',
    '@product/billing-harness#test',
    '@product/runtime-server#verify:schema-evolution',
    '@product/tools-harness#ci:audit',
    '@apps/product#verify:worker-bundle',
  ])
    expect(tasks).toContain(task);
  expect(tasks).not.toContain('test');
  expect(tasks).not.toContain('test:contract');
  expect(tasks).not.toContain('test:spec:0');
});
