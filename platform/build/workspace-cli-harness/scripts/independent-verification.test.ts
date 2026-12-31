import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { MAX_SPEC_PARTS } from './test-parts';
import { NIGHTLY_SUITES } from './verify-profile';
import { ROOT, suiteWorkflowFile, workflow } from './verify-workflow-fixture';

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
      const tasks = shards.flatMap((index) => {
        const parts = [];
        for (let i = 0; i < MAX_SPEC_PARTS; i++)
          if (i % shards.length === index) parts.push(i);
        return parts;
      });
      expect(tasks.sort((a, b) => a - b)).toEqual(
        Array.from({ length: MAX_SPEC_PARTS }, (_, i) => i)
      );
      expect(job.steps?.at(-1)?.run).toContain('--concurrency=2');
    }
  }
});

test('interval checks run independently and keep only the latest pending schedule', () => {
  for (const name of [
    'browser-contracts',
    'journeys',
    'code-scanning',
    'dependency-security',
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
    'behavioral-tests',
    'schema-evolution',
    'secret-scanning',
    'version-skew',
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
  ).toBe("github.event_name == 'push' && github.run_attempt == 1");
  expect(check.run).toBe('./mise-tasks/verify-source "$SCOPE"');
  const script = readFileSync(join(ROOT, 'mise-tasks/verify-source'), 'utf8');
  expect(script).toContain(
    'QUINT_REPLAY_TRACES=all PBT_NUM_RUNS=200 HARNESS_FUZZ_SEEDS=2'
  );
  expect(script).toContain('test:unit:{1..9}');
  expect(script).toContain('test:contract:{0..4}');
});
