import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  NIGHTLY_GATE_JOBS,
  VERIFY_NIGHTLY_SUITES,
} from './verify-nightly-verdict';
import { NIGHTLY_JOB_MINUTES, NIGHTLY_SUITES } from './verify-profile';
import { ROOT, workflow } from './verify-workflow-fixture';

const nightly = workflow('verify-nightly.yml');
const visual = workflow('verify-nightly-visual.yml');
const nightlyWorkflows = [nightly, visual];

type SuiteShape = {
  readonly shards: number;
  readonly deadlineSeconds: number;
  readonly workflow: string;
};

function expectSuiteJob(suite: string, config: SuiteShape): void {
  const job = present(
    workflow(config.workflow).jobs[`verify-nightly-${suite}`],
    'nightly.jobs[`verify-nightly-${suite}`]'
  );
  const run = present(
    present(job.steps, 'job.steps').find(
      (step) => step.name === `verify-nightly:${suite}`
    ),
    'job.steps!.find( (step) => step.name === `verify-nightly:${suite}` )'
  );
  expect(run.run).toContain(
    `platform/build/workspace-cli-harness/scripts/turbo-ci-run.ts verify-nightly:${suite}`
  );
  expect(Number(run['timeout-minutes']) * 60).toBeGreaterThan(
    config.deadlineSeconds
  );
  expect(
    present(job['timeout-minutes'], "job['timeout-minutes']") * 60
  ).toBeGreaterThan(Number(run['timeout-minutes']) * 60);
  const upload = present(
    present(job.steps, 'job.steps').find((step) =>
      step.uses?.startsWith('actions/upload-artifact@')
    ),
    "job.steps!.find((step) => step.uses?.startsWith('actions/upload-artifact@') )"
  );
  expect(upload.if).toBe('always() && !cancelled()');
  expect(upload.with?.['name']).toBe(
    config.shards > 1
      ? `verify-nightly-${suite}-\${{ github.run_id }}-\${{ matrix.shard }}`
      : `verify-nightly-${suite}-\${{ github.run_id }}`
  );
  expect(
    present(job.steps, 'job.steps').some((step) => 'continue-on-error' in step)
  ).toBe(false);
}

describe('Verify Nightly triggers', () => {
  test('runs every night on main and by hand, and never on a pull request', () => {
    expect(Object.keys(nightly.on).sort()).toEqual([
      'schedule',
      'workflow_dispatch',
    ]);
    expect(nightly.on['schedule']).toEqual([{ cron: '23 4 * * *' }]);
    expect(nightly.env['VERIFY_PROFILE']).toBe('nightly');
    expect(nightly.concurrency['cancel-in-progress']).toBe(
      "${{ github.event_name == 'workflow_dispatch' && inputs.group != '' && inputs.group != 'all' }}"
    );
    expect(nightly.env['SECRETS_ENV']).toBe('dev');
    const text = readFileSync(
      join(ROOT, '.github/workflows/verify-nightly.yml'),
      'utf8'
    );
    expect(text).not.toMatch(/environment: production|deploy:local/);
    expect(nightly.permissions).toEqual({ contents: 'read' });
  });

  test('visual checks run every night once Verify Nightly has ended, and by hand', () => {
    expect(Object.keys(visual.on).sort()).toEqual([
      'schedule',
      'workflow_dispatch',
    ]);
    expect(visual.on['schedule']).toEqual([{ cron: '8 5 * * *' }]);
    expect(visual.env).toEqual(nightly.env);
    expect(visual.concurrency['cancel-in-progress']).toBe(false);
    expect(visual.permissions).toEqual({ contents: 'read' });
  });

  test('the gate jobs run inline at nightly depth with remote cache credentials', () => {
    expect(nightly.env['TURBO_TOKEN']).toBe('${{ secrets.TURBO_TOKEN }}');
    for (const id of NIGHTLY_GATE_JOBS) {
      expect(nightly.jobs[id]?.uses, id).toBeUndefined();
      expect(nightly.jobs[id]?.env?.['VERIFY_CI_STAGE'], id).toBe('nightly');
    }
    expect(nightly.jobs['verify-nightly-gate-start']?.env).toMatchObject({
      VERIFY_SHARDS: '8',
      VERIFY_CONCURRENCY: '4',
      VERIFY_MAX_PARALLEL: '4',
    });
    expect(nightly.jobs['verify-nightly-gate-shards']?.strategy).toMatchObject({
      'max-parallel': 4,
    });
  });
});

describe('Verify Nightly budgets', () => {
  test('no nightly job or step outlives the nightly time limit', () => {
    for (const [id, job] of nightlyWorkflows.flatMap((source) =>
      Object.entries(source.jobs)
    )) {
      if (job.uses !== undefined) continue;
      expect(job['timeout-minutes'], id).toBeLessThanOrEqual(
        NIGHTLY_JOB_MINUTES
      );
      for (const step of job.steps ?? [])
        if (typeof step['timeout-minutes'] === 'number')
          expect(step['timeout-minutes'], step.name).toBeLessThan(
            present(job['timeout-minutes'], "job['timeout-minutes']")
          );
    }
  });

  test('all suites share the timestamp read at Nightly admission', () => {
    for (const [id, job] of nightlyWorkflows.flatMap((source) =>
      Object.entries(source.jobs)
    )) {
      if (id === 'verify-nightly-admission') continue;
      expect([job.needs].flat(), id).toContain('verify-nightly-admission');
      const source = '${{ needs.verify-nightly-admission.outputs.created_at }}';
      if (job.uses) expect(job.with?.['created-at'], id).toBe(source);
      else expect(job.steps?.[0]?.env?.['SHARED_CREATED_AT'], id).toBe(source);
    }
  });
});

describe('Verify Nightly suite jobs', () => {
  test('only the declared suites and diagnostics run after shared admission', () => {
    const groups = [
      'gate',
      ...VERIFY_NIGHTLY_SUITES,
      'storybook',
      'pr-load',
      'admission',
      'end',
    ];
    const jobIds = new Set([
      ...groups.map((group) => `verify-nightly-${group}`),
      ...NIGHTLY_GATE_JOBS,
    ]);
    expect(Object.keys(nightly.jobs).sort()).toEqual([...jobIds].sort());
    expect(Object.keys(visual.jobs).sort()).toEqual(
      Object.entries(NIGHTLY_SUITES)
        .filter(([, config]) => config.workflow === 'verify-nightly-visual.yml')
        .map(([suite]) => `verify-nightly-${suite}`)
        .concat('verify-nightly-admission')
        .sort()
    );
    for (const [suite, config] of Object.entries(NIGHTLY_SUITES))
      expectSuiteJob(suite, config);
  });
});

test('visual, coverage, and gate matrices start flat with bounded parallelism', () => {
  expect(visual.jobs['verify-nightly-visual']?.strategy).toMatchObject({
    'fail-fast': false,
    'max-parallel': 12,
    matrix: { shard: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
  });
  expect(nightly.jobs['verify-nightly-coverage']?.strategy).toMatchObject({
    'fail-fast': false,
    'max-parallel': 3,
    matrix: { shard: [1, 2, 3] },
  });
  expect(nightly.jobs['verify-nightly-browser']?.strategy).toMatchObject({
    'fail-fast': false,
    'max-parallel': 2,
  });
  const end = nightly.jobs['verify-nightly-end'];
  for (const id of [
    ...NIGHTLY_GATE_JOBS,
    'verify-nightly-coverage',
    'verify-nightly-browser',
  ])
    expect(end?.needs).toContain(id);
});

test('the coverage job installs the pinned Chrome before tests that need a browser run', () => {
  const steps = present(
    nightly.jobs['verify-nightly-coverage']?.steps,
    "nightly.jobs['verify-nightly-coverage'].steps"
  );
  const renderer = steps.findIndex(
    (step) => step.uses === './.github/actions/visual-renderer'
  );
  const coverage = steps.findIndex(
    (step) => step.name === 'verify-nightly:coverage'
  );
  expect(renderer).toBeGreaterThanOrEqual(0);
  expect(renderer).toBeLessThan(coverage);
});

test('the PR workload runner imports from its own snapshot after changing revisions', () => {
  const steps = nightly.jobs['verify-nightly-pr-load']?.steps ?? [];
  const select = present(
    steps.find((step) => step.name === 'Select a merged workload')?.run,
    'copy the workload runner'
  );
  const execute = steps.find((step) => step.name === 'Execute PR checks')?.run;
  const runner = 'platform/build/workspace-cli-harness/scripts/pr-load.ts';
  expect(execute).toBe(
    `bun --tsconfig-override "$RUNNER_TEMP/tsconfig.json" "$RUNNER_TEMP/${runner}"`
  );
  const files = present(
    /cp --parents ([^"]+)"\$RUNNER_TEMP"/.exec(select)?.[1],
    'files staged before changing revisions'
  );
  const root = mkdtempSync(join(tmpdir(), 'pr-load-'));
  try {
    for (const file of files.replaceAll('\\\n', ' ').trim().split(/\s+/)) {
      expect(file).toMatch(/^(?:[a-z-]+\/)*[a-z.-]+\.(?:json|ts)$/);
      const copy = join(root, file);
      mkdirSync(dirname(copy), { recursive: true });
      copyFileSync(join(ROOT, file), copy);
    }
    const probe = spawnSync(
      process.execPath,
      [
        '--tsconfig-override',
        join(root, 'tsconfig.json'),
        '-e',
        `import './${runner}'`,
      ],
      { cwd: root, encoding: 'utf8', timeout: 15_000 }
    );
    expect(probe.status, probe.stderr).toBe(0);
  } finally {
    removeTree(root);
  }
});
