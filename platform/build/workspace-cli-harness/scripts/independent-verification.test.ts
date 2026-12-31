import { suiteWorkflowFile } from './verify-workflow-fixture';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { MAX_SPEC_PARTS } from './test-parts';
import { NIGHTLY_SUITES } from './verify-profile';
import { ROOT, workflow } from './verify-workflow-fixture';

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
    'typecheck',
    'lint',
    'unit-tests',
    'games',
    'architecture',
    'specifications',
    'generated',
    'contracts',
    'browser-contracts',
    'journeys',
    'code-scanning',
    'workflow-security',
    'dependency-security',
    'regression-testing',
    'walkthroughs',
    'ui-quality',
    'full-unit-tests',
    'full-contracts',
    'behavior',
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

test('the frequent source checks consult task caches without skipping execution', () => {
  for (const name of [
    'typecheck',
    'lint',
    'unit-tests',
    'games',
    'contracts',
  ]) {
    const suite = workflow(suiteWorkflowFile(name));
    const steps = present(suite.jobs[name]?.steps, name);
    const cache = present(
      steps.find((step) => step.with?.['path'] === '.turbo/cache'),
      name
    );
    expect(cache.with?.['key']).toContain('github.sha');
    expect(cache.with?.['key']).toContain('github.job');
    expect(cache.with?.['restore-keys']).toBeUndefined();
    expect(cache.if).toBe(
      "github.event_name == 'schedule' && github.run_attempt == 1"
    );
    const check = present(steps.at(-1), name);
    expect(check.run).toContain('bunx turbo run');
    expect(check.if).toBeUndefined();
  }
});

test('daily unit and contract suites still exercise the full workspace with fresh inputs', () => {
  for (const name of ['full-unit-tests', 'full-contracts']) {
    const suite = workflow(suiteWorkflowFile(name));
    const steps = present(suite.jobs[name]?.steps, name);
    const command = present(steps.at(-1)?.run, name);
    expect(command).toContain(
      'QUINT_REPLAY_TRACES=all PBT_NUM_RUNS=200 HARNESS_FUZZ_SEEDS=2'
    );
    expect(command).not.toContain('--filter=@');
    expect(JSON.stringify(steps)).not.toContain('.turbo/cache');
  }
});
