import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { jsonRecordField } from './json-fields';
import {
  MAX_CONTRACT_PARTS,
  MAX_SPEC_PARTS,
  UNIT_PART_TASKS,
} from './test-parts';
import { readRootTurbo } from './turbo-config';
import { NIGHTLY_SUITES } from './verify-profile';
import {
  ROOT,
  type Step,
  suiteWorkflowFile,
  workflow,
} from './verify-workflow-fixture';
import { repositoryWorkspace } from './workspace-model';
import { workspace } from './workspace-tools';

function taskGraph(steps: readonly Step[] | undefined): Step | undefined {
  const last = steps?.at(-1);
  return last?.uses === './.github/actions/verification-outputs'
    ? steps?.at(-2)
    : last;
}

function selection(scope: string, env: Record<string, string> = {}) {
  const run = Bun.spawnSync(['./mise-tasks/verify-source', scope, '--list'], {
    cwd: ROOT,
    env: { PATH: process.env['PATH'], ...env },
  });
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return run.stdout.toString().trim().split('\n');
}

test('each model and benchmark runs in the scheduled suite with its tools', () => {
  for (const [script, suite] of [
    ['formal-nightly', 'coverage'],
    ['bench', 'performance'],
  ] as const) {
    const expected = repositoryWorkspace()
      .packages.filter((pkg) => jsonRecordField(pkg.raw, 'scripts')?.[script])
      .map((pkg) => pkg.name + '#' + script);
    const scheduled: readonly string[] = NIGHTLY_SUITES[suite].tasks;
    expect(
      scheduled.filter((task) => task.endsWith('#' + script)).sort()
    ).toEqual(expected.sort());
  }
  const performance = workflow(suiteWorkflowFile('performance'));
  expect(performance.jobs['verify-nightly-performance']?.steps).toContainEqual(
    expect.objectContaining({ uses: './.github/actions/visual-renderer' })
  );
});

// regression: github-verify-plan-output-secret-masking
// regression: github-artifact-download-missing-runtime-token
// regression: verify-evidence-system-tar-windows
// regression: verify-non-browser-host-fingerprint
// regression: reports-verdict-downloads-snapshots
// regression: reports-ci-aggregation-disk
// regression: verify-artifact-download-encoded-credentials
// regression: verify-nonbrowser-host-key-missing
// regression: verify-rerun-missing-plan
// regression: nightly-gate-default-shell-missing-after-late-admission
// regression: nightly-matrix-admission-metadata-timeout
// regression: nightly-cancellation-overruns-ceiling
// regression: verify-cancel-holds-concurrency
// regression: verify-repeated-mise-cache-stall
// regression: release-tool-install-rate-limit
// regression: nightly-visual-after-gate-exceeds-mandate
test('a scheduled suite can start or rerun from its own checkout', () => {
  for (const name of Object.keys(NIGHTLY_SUITES)) {
    const suite = workflow(suiteWorkflowFile(name));
    expect(Object.keys(suite.on).sort()).toEqual([
      'schedule',
      'workflow_dispatch',
    ]);
    expect(suite.concurrency.group).toContain('github.workflow');
    expect(suite.concurrency.group).toContain('github.event_name');
    expect(suite.concurrency['cancel-in-progress']).toBeFalsy();
    const jobs = Object.values(suite.jobs);
    expect(jobs).toHaveLength(1);
    const job = present(jobs[0], name);
    expect(job.needs).toBeUndefined();
    expect(job['timeout-minutes']).toBeGreaterThan(0);
    const steps = present(job.steps, name);
    expect(
      steps.filter((step) => step.uses === './.github/actions/setup')
    ).toHaveLength(1);
    expect(JSON.stringify(steps)).not.toMatch(
      /download-artifact|VERIFY_PLAN|ci-budget-shell|gh api|verify-plan|verify-verdict/
    );
  }
});

// regression: ci-nightly-diagnostic-claims-full-verdict
// regression: verify-evidence-masks-required-verdict
// regression: release-shared-apply-runner-delay
// regression: release-reapplies-shared-after-ui-and-journey-edits
// regression: release-reapplies-shared-for-nightly-and-board
// regression: release-verdict-without-plan
test('diagnostics and verification evidence cannot decide publication', () => {
  expect(Object.keys(workflow('verify-component-diagnostics.yml').on)).toEqual([
    'workflow_dispatch',
  ]);
  const release = readFileSync(
    join(ROOT, '.github/workflows/deploy-web.yml'),
    'utf8'
  );
  expect(release).not.toMatch(
    /verify-nightly|verify-verdict|verify-plan|verify-evidence|verify-results|reuse-shared-release/
  );
});

// regression: nightly-matrices-block-production-startup
// regression: nightly-visual-queued-partitions
// regression: nightly-visual-seven-waits-for-second-wave
// regression: nightly-gate-two-runner-deadline
// regression: nightly-gate-serial-task-execution
test('long suites bound concurrent runners and let queued partitions use their entire job timeout', () => {
  for (const name of ['visual', 'behavior']) {
    const config = workflow(suiteWorkflowFile(name));
    const job = present(Object.values(config.jobs)[0], name);
    const shards = job.strategy?.matrix?.shard;
    if (!Array.isArray(shards)) throw new Error('missing partitions');
    expect(shards).toHaveLength(12);
    expect(job.strategy).toMatchObject({
      'fail-fast': false,
      'max-parallel': 4,
    });
    expect(job.needs).toBeUndefined();
    expect(JSON.stringify(job.steps)).not.toContain('CI_STAGE_DEADLINE');
    if (name === 'behavior') {
      expect(job.env?.['TOTAL']).toBe('${{ strategy.job-total }}');
      expect(job.env?.['SHARD']).toBe('${{ matrix.shard }}');
      expect(taskGraph(job.steps)?.run).toBe(
        './mise-tasks/verify-source Behavior'
      );
      const tasks = shards.flatMap((shard) =>
        selection('Behavior', {
          SHARD: String(shard),
          TOTAL: String(shards.length),
        }).filter((task) => !task.startsWith('--filter='))
      );
      expect(tasks.sort()).toEqual(
        Array.from(
          { length: MAX_SPEC_PARTS },
          (_, i) => 'test:spec:' + i
        ).sort()
      );
    }
  }
});

test('CodeQL scans both languages independently with stable result categories', () => {
  const job = workflow('verify-code-scanning.yml').jobs['code-scanning'];
  expect(job?.name).toBe('code-scanning:${{ matrix.scope }}');
  expect(job?.strategy).toMatchObject({
    'fail-fast': false,
    matrix: {
      include: [
        { scope: 'javascript', language: 'javascript-typescript', minutes: 30 },
        { scope: 'actions', language: 'actions', minutes: 10 },
      ],
    },
  });
  expect(job?.steps?.at(-2)?.with?.['languages']).toBe(
    '${{ matrix.language }}'
  );
  expect(job?.steps?.at(-1)?.with?.['category']).toBe(
    '/language:${{ matrix.language }}'
  );
});

test('interval checks run independently and keep only the latest pending schedule', () => {
  for (const name of [
    'browser-contracts',
    'journeys',
    'code-scanning',
    'dependency-security',
    'infrastructure-drift',
    'regression-testing',
    'walkthroughs',
    'ui-quality',
    'postgres',
    'exploratory-testing',
    ...Object.keys(NIGHTLY_SUITES),
  ]) {
    const suite = workflow(suiteWorkflowFile(name));
    expect(Object.keys(suite.on).sort(), name).toEqual([
      'schedule',
      'workflow_dispatch',
    ]);
    expect(suite.concurrency['cancel-in-progress'], name).toBe(false);
    expect(suite.concurrency.group, name).not.toContain('github.sha');
    expect(suite.concurrency, name).not.toHaveProperty('queue');
    expect(JSON.stringify(suite.jobs), name).not.toContain(
      'github.event.before'
    );
  }
});

test('push verification has independent budgets, manual recovery and no upstream release', () => {
  for (const name of [
    'source',
    'typecheck',
    'lint',
    'unit-tests',
    'contracts',
    'behavioral-tests',
    'schema-evolution',
    'secret-scanning',
  ]) {
    const suite = workflow('verify-' + name + '.yml');
    expect(suite.on).toMatchObject({
      push: { branches: ['main'] },
      workflow_dispatch: null,
    });
    expect(suite.concurrency['cancel-in-progress']).toBe(false);
    expect(suite.concurrency).not.toHaveProperty('queue');
    for (const job of Object.values(suite.jobs))
      expect(job.needs).toBeUndefined();
  }
  const job = present(workflow('verify-source.yml').jobs['source'], 'source');
  const scopes = present(job.strategy?.matrix?.include, 'scopes');
  expect(job.strategy).toMatchObject({ 'fail-fast': false, 'max-parallel': 4 });
  for (const item of scopes) expect(item.minutes).toBeGreaterThan(0);
  const steps = present(job.steps, 'source steps');
  const check = present(
    steps.find((step) => step.name === 'Run the task graph'),
    'run graph'
  );
  expect(check.if).toBeUndefined();
  expect(
    steps.find((step) => step.uses === './.github/actions/verification-inputs')
      ?.if
  ).toBe(
    "github.event_name == 'push' && github.run_attempt == 1 && matrix.scope != 'Integration'"
  );
  expect(check.run).toBe('./mise-tasks/verify-source "$SCOPE"');
  const script = readFileSync(join(ROOT, 'mise-tasks/verify-source'), 'utf8');
  expect(script).toContain('QUINT_REPLAY_TRACES=all PBT_NUM_RUNS=200');
  expect(script).toContain('--concurrency=2');
});

const OWN_WORKFLOWS = {
  'typecheck.yml': 'Typecheck',
  'lint.yml': 'Lint',
  'unit-tests.yml': 'Other unit tests',
  'contracts.yml': 'Contracts',
};

test.each(Object.entries(OWN_WORKFLOWS))(
  'slow checks queue apart from the quick source checks: %s runs %s',
  (file, scope) => {
    const { concurrency, jobs } = workflow('verify-' + file);
    expect(concurrency.group).toContain('github.workflow');
    const [job, ...others] = Object.values(jobs);
    expect(others).toEqual([]);
    const split = ' (${{ matrix.part }}/${{ strategy.job-total }})';
    expect(job?.name.replace(split, '')).toBe(scope);
    expect(taskGraph(job?.steps)?.run?.replaceAll("'", '')).toBe(
      './mise-tasks/verify-source ' + scope
    );
    expect(job?.if).toBeUndefined();
    expect(taskGraph(job?.steps)?.if).toBeUndefined();
    expect(JSON.stringify(jobs)).not.toMatch(/continue-on-error|\|\|/);
    const scopes =
      workflow('verify-source.yml').jobs['source']?.strategy?.matrix?.include;
    expect(scopes?.map((entry) => entry.scope)).not.toContain(scope);
  }
);

test.each([
  ['lint.yml', 'Lint'],
  ['unit-tests.yml', 'Other unit tests'],
])(
  'the machines of %s share its packages without leaving any out',
  (file, scope) => {
    const job = present(
      Object.values(workflow('verify-' + file).jobs)[0],
      scope
    );
    const parts = present(job.strategy?.matrix?.part, scope);
    expect(job.strategy?.['fail-fast']).toBe(false);
    expect(job.env?.['PART']).toBe('${{ matrix.part }}');
    for (const action of ['inputs', 'outputs'])
      expect(
        job.steps?.find(
          (step) => step.uses === './.github/actions/verification-' + action
        )?.with?.['scope']
      ).toBe(scope + ' ${{ matrix.part }}');
    const whole = selection(scope);
    const added = parts.map((part) => {
      const chosen = selection(scope, { PART: String(part) });
      expect(chosen.slice(0, whole.length)).toEqual(whole);
      return chosen.slice(whole.length);
    });
    const rest = present(added.pop(), scope);
    const taken = added.flat();
    expect(new Set(taken).size).toBe(taken.length);
    expect(rest).toEqual(
      taken.map((filter) => filter.replace('--filter=', '--filter=!'))
    );
    for (const part of [0, parts.length + 1])
      expect(() => selection(scope, { PART: String(part) })).toThrow();
  }
);

test('source scopes cover all unit and contract parts, repository policy and isolated test runners', () => {
  const job = present(workflow('verify-source.yml').jobs['source'], 'source');
  const own = Object.entries(OWN_WORKFLOWS).map(([file, scope]) => ({
    scope,
    tools: Object.values(workflow('verify-' + file).jobs)[0]?.steps?.find(
      (step) => step.uses === './.github/actions/setup'
    )?.with?.['tools'],
  }));
  const scopes = [...present(job.strategy?.matrix?.include, 'scopes'), ...own];
  const selections = new Map(
    scopes.map(({ scope }) => [scope, selection(scope)])
  );
  expect(selections.size).toBe(scopes.length);
  expect(selections.get('Specifications')).not.toContain(
    '@product/release-gate-harness#ci:spec-ownership'
  );
  for (const { scope, tools } of scopes) {
    for (const task of selections.get(scope) ?? []) {
      for (const tool of workspace.verification.tools[task] ?? [])
        expect(tools?.split(' '), task).toContain(tool);
    }
  }
  const tasks = [...selections.values()].flat();
  for (const task of [
    'test:posix',
    '@apps/api#verify:api',
    '@platform/workspace-cli-harness#verify:holdouts',
    '@product/infra-server#lint:tofu',
  ])
    expect(
      tasks.filter((name) => name === task),
      task
    ).toEqual([task]);
  expect(readRootTurbo(ROOT).tasks?.['test:posix']?.cache).toBe(false);
  expect(selections.get('Generated')).toContain(
    '@product/infra-server#lint:tofu'
  );
  for (const name of ['Fast unit tests', 'Game Tests', 'Other unit tests'])
    expect(
      selections.get(name)?.filter((task) => !task.startsWith('--'))
    ).toEqual(['test', ...UNIT_PART_TASKS]);
  expect(
    selections.get('Contracts')?.filter((task) => !task.startsWith('--'))
  ).toEqual([
    'test:contract',
    ...Array.from(
      { length: MAX_CONTRACT_PARTS },
      (_, index) => 'test:contract:' + index
    ),
    'verify:board-contract',
  ]);
  expect(() => selection('Behavior', { SHARD: '12', TOTAL: '12' })).toThrow();
});

test('Swift source verification runs the native tests once and retains measured coverage', () => {
  const job = present(workflow('verify-source.yml').jobs['swift'], 'Swift job');
  expect(job.needs).toBeUndefined();
  expect(job.if).toBeUndefined();
  expect(selection('Swift')).toEqual(['lint', 'test', '--filter=*-swift']);
  const steps = present(job.steps, 'Swift steps');
  expect(
    steps.some((step) => step.run === './mise-tasks/verify-source Swift')
  ).toBe(true);
  const upload = steps.find((step) =>
    step.uses?.startsWith('actions/upload-artifact@')
  );
  expect(upload?.with).toMatchObject({
    path: '.cache/swift-coverage.json',
    'if-no-files-found': 'error',
  });
  const swift = repositoryWorkspace().packages.filter(
    (pkg) => pkg.raw['language'] === 'swift'
  );
  expect(swift.length).toBeGreaterThan(0);
  for (const pkg of swift) {
    expect(pkg.name).toEndWith('-swift');
    expect(jsonRecordField(pkg.raw, 'scripts')?.['test']).toMatch(
      /(swift|xcode)-task\.ts test$/
    );
    const testTask = readRootTurbo(join(ROOT, pkg.dir)).tasks?.['test'];
    expect(testTask?.env).toContain('VERIFY_SWIFT_COVERAGE');
    expect(testTask?.outputs).toContain('.cache/swift-coverage.json');
  }
});
