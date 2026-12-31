import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import { assertProperty } from '@platform/property-shared/assert-property';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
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
import { MAIN_VERIFY_TASKS, RELEASE_JOURNEY_TASKS } from './turbo-ci-catalog';
import { readTurboTasks } from './turbo-config';

isolateGitFixtures();

const workflowShape = objectOf({
  env: recordOf(isAny),
  jobs: recordOf(
    objectOf({
      env: optional(recordOf(isAny)),
      steps: arrayOf(
        objectOf({
          id: optional(isString),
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

function verifyWorkflow(file = 'verify-nightly.yml'): Workflow {
  return checked(
    workflowShape,
    Bun.YAML.parse(
      readFileSync(
        join(import.meta.dirname, '../../../../.github/workflows', file),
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
    '@product/storybook-harness#storybook:coverage',
  ]);
  expect(
    verifyWorkflow().jobs['verify-nightly-gate-start']?.env?.[
      'VERIFY_NIGHTLY_VISUAL_MATRIX'
    ]
  ).toBe(
    "${{ github.event_name == 'schedule' || !inputs.group || inputs.group == 'all' }}"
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
    verifyWorkflow().jobs['verify-nightly-gate-start'],
    'verify-nightly-gate-start job'
  ).steps;
  const renderer = steps.findIndex(
    (step) =>
      step.uses === './.github/actions/visual-renderer' &&
      step.if === "env.VERIFY_NIGHTLY_VISUAL_MATRIX != 'true'"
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
    '//#task:deps:cycles',
    '//#task:deps:unused',
    '@platform/workspace-cli-harness#verify:root-lint',
    '@platform/workspace-cli-harness#ci:syncpack',
    '@platform/workspace-cli-harness#ci:workspace-lifecycle',
    '@platform/workspace-cli-harness#ci:cache-hygiene',
    '@platform/workspace-cli-harness#ci:package-names',
    '@platform/workspace-cli-harness#ci:technology-footprint',
    '@product/release-gate-harness#ci:conformance',
    'tc',
    'lint',
    'test',
    'test:unit:1',
    'test:unit:2',
    'test:unit:3',
    'test:unit:4',
    'test:unit:5',
    'test:unit:6',
    'test:unit:7',
    'test:unit:8',
    'test:unit:9',
    '@apps/stack#verify:worker-retirement',
    '@apps/stack#verify:bundle-budget',
    '@apps/stack#verify:worker-bundle',
    '@product/app-shell-server#verify:schema-evolution',
    '@platform/workspace-cli-harness#verify:actionlint',
    '@platform/workspace-cli-harness#verify:secrets',
    '@platform/workspace-cli-harness#verify:workflow-security',
    '@platform/workspace-cli-harness#verify:holdouts',
  ]);
  for (const task of PR_TASKS) expect(MAIN_VERIFY_TASKS).toContain(task);
});

test('Release preserves irreversible-change and security safeguards before it deploys', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of [
    'tc',
    'lint',
    'test',
    '@platform/workspace-cli-harness#verify:secrets',
    '@platform/workspace-cli-harness#verify:workflow-security',
    '@platform/workspace-cli-harness#verify:holdouts',
    '@product/app-shell-server#verify:schema-evolution',
    '@apps/stack#verify:worker-bundle',
  ])
    expect(tasks).toContain(task);
  for (const task of [
    '@product/permissions-harness#test',
    '@platform/db-seed-shared#test',
    '@platform/sign-in-harness#test',
  ])
    expect(isBlockingCiTask(task, tasks)).toBe(true);
});

// regression: consistency-gates-nightly-only
test('Release holds main to the catalog, spec language and chart ownership gates', () => {
  const tasks = ciStageTasks(MAIN_VERIFY_TASKS, 'release');
  for (const task of [
    '@product/release-gate-harness#ci:i18n',
    '@product/release-gate-harness#ci:specs',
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
    task.startsWith('@product/storybook-harness#ci:storybook:')
  );
  expect(stories.length).toBeGreaterThan(0);
  expect(release).toEqual(nightly.filter((task) => !stories.includes(task)));
  for (const task of [
    '@product/release-gate-harness#verify:brand-policy',
    '@product/release-gate-harness#verify:rebrand',
    '@platform/workspace-cli-harness#ci:cache-hygiene',
    '@apps/api#test',
    '@product/billing-harness#test',
    '@product/storybook-harness#test',
    '@product/app-shell-client#test',
    '@product/infra-server#test',
    '@platform/workspace-cli-harness#test',
    '@product/sokoban-harness#test:spec:0',
    '@product/light-cycles-harness#test:spec:0',
    '@product/game-plugins-harness#test:contract:0',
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
      join(import.meta.dirname, '../../../../.github/workflows/verify-pr.yml'),
      'utf8'
    )
  ).toContain(
    'product/developer-tools/release-gate-harness/scripts/verify-pr-preflight.ts'
  );
  const full = verifyWorkflow().jobs;
  expect(
    present(
      full['verify-nightly-gate-shards'],
      "full['verify-nightly-gate-shards']"
    ).steps.find((step) => step.uses === './.github/actions/setup')?.with?.[
      'tools'
    ]
  ).toBe("${{ steps.tools.outputs.install || '' }}");
  expect(
    present(
      full['verify-nightly-gate'],
      "full['verify-nightly-gate']"
    ).steps.find((step) => step.uses === './.github/actions/setup')?.with?.[
      'tools'
    ]
  ).toContain('needs.verify-nightly-gate-start.outputs.consumers');
});

test('a misspelled stage cannot silently remove verification', () => {
  expect(() => ciStageTasks(MAIN_VERIFY_TASKS, 'relese')).toThrow(
    'Unknown CI stage'
  );
});

// regression: release-schema-compared-to-itself
test('schema evolution and task selection use immutable PR or queue revisions', () => {
  const { env } = verifyWorkflow('verify-pr.yml');
  expect(env['PR_BASE']).toBe(
    '${{ github.event.merge_group.base_sha || github.event.pull_request.base.sha }}'
  );
  expect(env['PR_HEAD']).toBe(
    '${{ github.event.merge_group.head_sha || github.event.pull_request.head.sha }}'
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
  expect(
    verifyWorkflow().jobs['verify-nightly-gate-start']?.env?.['VERIFY_CI_STAGE']
  ).toBe('nightly');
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
                !task.startsWith('@product/storybook-harness#ci:storybook:')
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
    '@apps/stack#test:release-journeys:critical',
    '@product/billing-harness#test',
    '@product/app-shell-server#verify:schema-evolution',
    '@platform/workspace-cli-harness#ci:audit',
    '@apps/stack#verify:worker-bundle',
  ])
    expect(tasks).toContain(task);
  expect(tasks).not.toContain('test');
  expect(tasks).not.toContain('test:contract');
  expect(tasks).not.toContain('test:spec:0');
});

test('queue scope includes earlier entries even with a docs-only tip and rejects another checkout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-scope-'));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
      {
        cwd: dir,
        encoding: 'utf8',
      }
    ).trim();
  const commit = (path: string) => {
    writeFileSync(join(dir, path), 'file');
    git('add', path);
    git('commit', '-qm', path);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q');
    const base = commit('base');
    const infra = 'product/infrastructure/infra-server';
    mkdirSync(join(dir, infra), { recursive: true });
    const earlier = commit(infra + '/example.ts');
    const head = commit('README.md');
    const env = {
      ...process.env,
      RUNNER_TEMP: dir,
      GITHUB_OUTPUT: join(dir, 'output'),
      GH_EVENT: 'merge_group',
      PR_BASE: base,
      PR_HEAD: head,
      GITHUB_SHA: head,
    };
    const steps = verifyWorkflow('verify-pr.yml').jobs['verify-shards']?.steps;
    const command = present(
      steps?.find((step) => step.id === 'scope')?.run,
      'PR scope'
    );
    const run = (overrides: NodeJS.ProcessEnv) =>
      spawnSync('bash', ['-c', command], {
        cwd: dir,
        env: { ...env, ...overrides },
      }).status;
    expect(run({})).toBe(0);
    expect(readFileSync(env.GITHUB_OUTPUT, 'utf8')).toBe(
      'docs=false\ninfra=true\n'
    );
    for (const changed of [
      { PR_BASE: head },
      { PR_BASE: '' },
      { GITHUB_SHA: earlier },
      { PR_HEAD: earlier, GITHUB_SHA: earlier },
    ])
      expect(run(changed)).not.toBe(0);
  } finally {
    removeTree(dir);
  }
});
