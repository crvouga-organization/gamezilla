import { describe, expect, test } from 'bun:test';

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { isRecord } from './json-narrow';
import { activeProfile } from './verify-profile';

const WORKFLOW = join(
  import.meta.dirname,
  '../../../../.github/workflows/verify-nightly.yml'
);

function alwaysConditions(workflow: string): readonly string[] {
  return [...workflow.matchAll(/^\s+if: (.+)$/gm)].map(
    (match) => match[1] ?? ''
  );
}

function loadWorkflow(file: string = WORKFLOW): unknown {
  return Bun.YAML.parse(readFileSync(file, 'utf8'));
}

function at(root: unknown, ...path: readonly string[]): unknown {
  let current = root;
  for (const key of path) {
    if (!isRecord(current)) return undefined;
    current = current[key];
  }
  return current;
}

function recordAt(
  root: unknown,
  ...path: readonly string[]
): Readonly<Record<string, unknown>> {
  const value = at(root, ...path);
  if (!isRecord(value))
    throw new TypeError(`${path.join('.')} is not a mapping`);
  return value;
}

function listAt(root: unknown, ...path: readonly string[]): readonly unknown[] {
  const value = at(root, ...path);
  if (!Array.isArray(value))
    throw new TypeError(`${path.join('.')} is not a list`);
  return value;
}

function allSteps(workflow: unknown): readonly unknown[] {
  return Object.values(recordAt(workflow, 'jobs')).flatMap((job) =>
    listAt(job, 'steps')
  );
}

function usesPrefix(step: unknown, prefix: string): boolean {
  const uses = at(step, 'uses');
  return typeof uses === 'string' && uses.startsWith(prefix);
}

function runIncludes(step: unknown, script: string): boolean {
  const run = at(step, 'run');
  return typeof run === 'string' && run.includes(script);
}

function uploadName(step: unknown): unknown {
  return usesPrefix(step, 'actions/upload-artifact@')
    ? at(step, 'with', 'name')
    : undefined;
}

function shardMatrixIsThePlanSchedule(): void {
  const workflow = loadWorkflow();
  expect(at(workflow, 'jobs', 'verify-nightly-gate-start', 'outputs')).toEqual({
    shards: '${{ steps.plan.outputs.shards }}',
    consumers: '${{ steps.plan.outputs.consumers }}',
  });
  const planStep = listAt(
    workflow,
    'jobs',
    'verify-nightly-gate-start',
    'steps'
  ).find((step) => at(step, 'id') === 'plan');
  expect(at(planStep, 'run')).toContain('verify-plan.ts');
  expect(at(workflow, 'jobs', 'verify-nightly-gate-shards', 'needs')).toEqual([
    'verify-nightly-admission',
    'verify-nightly-gate-start',
  ]);
  expect(at(workflow, 'jobs', 'verify-nightly-gate-shards', 'if')).toBe(
    "${{ needs.verify-nightly-gate-start.outputs.shards != '[]' }}"
  );
  expect(
    at(
      workflow,
      'jobs',
      'verify-nightly-gate-shards',
      'strategy',
      'matrix',
      'shard'
    )
  ).toBe('${{ fromJSON(needs.verify-nightly-gate-start.outputs.shards) }}');
  expect(at(workflow, 'jobs', 'verify-nightly-gate-shards', 'name')).toBe(
    'verify-nightly:gate-shards (${{ strategy.job-index }})'
  );
  expect(
    at(workflow, 'jobs', 'verify-nightly-gate-shards', 'env', 'VERIFY_SHARD')
  ).toBe('${{ strategy.job-index }}');
  expect(
    at(workflow, 'jobs', 'verify-nightly-gate-shards', 'concurrency')
  ).toEqual({
    group: "verify-nightly-gate-shard-${{ matrix.shard['-'] }}",
    queue: 'max',
  });
  expect(
    at(workflow, 'jobs', 'verify-nightly-gate-start', 'env', 'VERIFY_SHARDS')
  ).toBe('8');
}

function noWorkflowNamesADepth(): void {
  for (const file of readdirSync(join(WORKFLOW, '..')))
    expect(readFileSync(join(WORKFLOW, '..', file), 'utf8')).not.toMatch(
      /QUINT_REPLAY_TRACES|PBT_NUM_RUNS|FC_SEED/
    );
  const workflow = loadWorkflow();
  expect(at(workflow, 'env', 'VERIFY_PROFILE')).toBe('nightly');
  expect(Object.keys(recordAt(workflow, 'on'))).toEqual([
    'schedule',
    'workflow_dispatch',
  ]);
  expect(activeProfile({}).env).toEqual({});
}

function nightlyUploadsAreRetainedAndDeadlineIsLast(): void {
  const workflow = loadWorkflow();
  const uploads = allSteps(workflow).filter(
    (step) => uploadName(step) !== undefined
  );
  expect(uploads.length).toBeGreaterThan(0);
  expect(
    uploads.some((upload) => uploadName(upload) === 'release-verdict')
  ).toBe(false);
  for (const prefix of [
    'observability-traces-',
    'turbo-summary-',
    'verify-verdict',
    'verify-ci-details',
  ])
    expect(
      uploads.some((upload) => String(uploadName(upload)).startsWith(prefix))
    ).toBe(true);
  const gate = listAt(workflow, 'jobs', 'verify-nightly-gate', 'steps');
  expect(at(gate.at(-1), 'name')).toBe(
    'Confirm completion within the workflow deadline'
  );
  // regression: verify-rerun-missing-plan
  expect(
    gate.some((step) => at(step, 'name') === 'Delete transfer artifacts')
  ).toBe(false);
  expect(
    gate.some((step) => runIncludes(step, 'ci-artifacts.ts delete verify-'))
  ).toBe(false);
}

function gateShardsDoNotFailFast(): void {
  expect(
    at(
      loadWorkflow(),
      'jobs',
      'verify-nightly-gate-shards',
      'strategy',
      'fail-fast'
    )
  ).toBe(false);
}

function eachProfilePacksByItsDurations(): void {
  const workflow = loadWorkflow();
  const cacheSteps = allSteps(workflow).filter((step) =>
    usesPrefix(step, 'actions/cache/')
  );
  expect(cacheSteps).toHaveLength(2);
  const key =
    'verify-task-costs-v2-${{ env.VERIFY_PROFILE }}-${{ github.run_id }}-${{ github.run_attempt }}';
  for (const step of cacheSteps) expect(at(step, 'with', 'key')).toBe(key);
  expect(
    at(present(cacheSteps[0], 'cacheSteps[0]'), 'with', 'restore-keys')
  ).toBe('verify-task-costs-v2-${{ env.VERIFY_PROFILE }}-');
}

function publishAndVerdictSkipACancelledRun(): void {
  const holding = alwaysConditions(readFileSync(WORKFLOW, 'utf8')).filter(
    (condition) => condition.includes('always()')
  );
  expect(holding.length).toBeGreaterThan(0);
  expect(
    holding.every((condition) =>
      condition.replace(/^\$\{\{\s*/, '').startsWith('always() && !cancelled()')
    )
  ).toBe(true);
}

function expectPullRequestGate(workflow: unknown): void {
  const prWorkflow = loadWorkflow(join(WORKFLOW, '..', 'verify-pr.yml'));
  expect(Object.keys(recordAt(prWorkflow, 'jobs'))).toEqual([
    'verify-size',
    'verify-contracts',
    'verify-coverage',
    'verify-shards',
    'verify-end',
  ]);
  expect(Object.keys(recordAt(prWorkflow, 'on'))).toEqual([
    'pull_request',
    'merge_group',
  ]);
  expect(at(prWorkflow, 'on', 'merge_group')).toEqual({
    types: ['checks_requested'],
  });
  expect(at(prWorkflow, 'concurrency')).toEqual({
    group:
      'verify-pr-${{ github.event_name }}-${{ github.event.pull_request.number || github.event.merge_group.head_sha }}',
    'cancel-in-progress': "${{ github.event_name == 'pull_request' }}",
  });
  expect(at(workflow, 'on', 'pull_request')).toBeUndefined();
  expect(at(prWorkflow, 'on', 'pull_request')).toEqual({
    branches: ['main'],
    types: ['opened', 'reopened', 'synchronize', 'ready_for_review'],
  });
}

function expectVerifyEndGate(workflow: unknown): void {
  expect(at(workflow, 'jobs', 'verify-nightly-gate', 'needs')).toEqual([
    'verify-nightly-admission',
    'verify-nightly-gate-start',
    'verify-nightly-gate-shards',
  ]);
  expect(String(at(workflow, 'jobs', 'verify-nightly-gate', 'if'))).toContain(
    'always() && !cancelled()'
  );
  expect(
    at(workflow, 'jobs', 'verify-nightly-gate', 'continue-on-error')
  ).toBeUndefined();
  // regression: release-verdict-without-plan
  const gateSteps = listAt(workflow, 'jobs', 'verify-nightly-gate', 'steps');
  const download = gateSteps.find(
    (step) => at(step, 'name') === 'Download immutable plan'
  );
  expect(at(download, 'if')).toBe(
    "needs.verify-nightly-gate-start.outputs.shards != ''"
  );
  expect(
    at(workflow, 'jobs', 'verify-nightly-gate-shards', 'strategy', 'fail-fast')
  ).toBe(false);
}

function expectConsumersBeforeVerdict(workflow: unknown): void {
  const prWorkflow = loadWorkflow(join(WORKFLOW, '..', 'verify-pr.yml'));
  const end = listAt(workflow, 'jobs', 'verify-nightly-gate', 'steps');
  const consumers = end.findIndex((step) =>
    runIncludes(step, 'verify-consumers.ts')
  );
  const verdict = end.findIndex((step) =>
    runIncludes(step, 'verify-verdict.ts')
  );
  expect(consumers).toBeGreaterThan(-1);
  expect(at(end[consumers], 'if')).toBe(
    "needs.verify-nightly-gate-start.result == 'success'"
  );
  const pr = present(
    listAt(prWorkflow, 'jobs', 'verify-shards', 'steps').find((step) =>
      runIncludes(step, 'turbo-ci-run.ts verify:ci')
    ),
    "prWorkflow.jobs['verify-shards'].steps.find(turbo-ci-run.ts verify:ci)"
  );
  expect(at(pr, 'if')).toBeUndefined();
  expect(at(pr, 'continue-on-error')).toBeUndefined();
  expect(at(prWorkflow, 'jobs', 'verify-end', 'if')).toBe(
    'always() && !cancelled()'
  );
  expect(verdict).toBeGreaterThan(consumers);
  expect(end[verdict]).toMatchObject({
    if: 'always() && !cancelled()',
    env: {
      START_RESULT: '${{ needs.verify-nightly-gate-start.result }}',
      SHARD_RESULT: '${{ needs.verify-nightly-gate-shards.result }}',
    },
  });
  expect(at(end[verdict], 'continue-on-error')).toBeUndefined();
}

function expectOnlyTransferStepsContinueOnError(workflow: unknown): void {
  const end = listAt(workflow, 'jobs', 'verify-nightly-gate', 'steps');
  expect(
    end.filter(
      (candidate) =>
        at(candidate, 'continue-on-error') &&
        !/^(observability-traces|turbo-summary)-/.test(
          String(at(candidate, 'with', 'name') ?? '')
        )
    )
  ).toHaveLength(0);
}

function expectSingleMiseSetupAndNoStallSoftening(workflow: unknown): void {
  const shardSteps = listAt(
    workflow,
    'jobs',
    'verify-nightly-gate-shards',
    'steps'
  );
  // regression: verify-repeated-mise-cache-stall
  expect(
    shardSteps.filter(
      (step) =>
        at(step, 'uses') === './.github/actions/setup' ||
        usesPrefix(step, 'jdx/mise-action@')
    )
  ).toHaveLength(1);
  expect(
    at(
      shardSteps.find((step) => at(step, 'name') === 'Transfer raw evidence'),
      'continue-on-error'
    )
  ).toBeUndefined();
  expect(
    at(
      shardSteps.find((step) => at(step, 'name') === 'verify'),
      'continue-on-error'
    )
  ).toBeUndefined();
}

function requiredGateIsTheFullVerdictOnEveryTrigger(): void {
  const workflow = loadWorkflow();
  expectPullRequestGate(workflow);
  expectVerifyEndGate(workflow);
  expectConsumersBeforeVerdict(workflow);
  expectOnlyTransferStepsContinueOnError(workflow);
  expectSingleMiseSetupAndNoStallSoftening(workflow);
}

describe('Verify workflow cancellation', () => {
  test(
    'the shard matrix is the plan schedule, and a shard is numbered by its place in it',
    shardMatrixIsThePlanSchedule
  );
  test(
    'no workflow names a depth: the profile decides for nightly',
    noWorkflowNamesADepth
  );
  test(
    'the nightly gate retains verdicts and evidence without release cleanup',
    nightlyUploadsAreRetainedAndDeadlineIsLast
  );
  test(
    'nightly gate shards never cancel siblings on failure',
    gateShardsDoNotFailFast
  );
  test(
    'each profile packs by its own measured durations',
    eachProfilePacksByItsDurations
  );
  // regression: verify-cancel-holds-concurrency
  test(
    'publish and the verdict skip a cancelled run',
    publishAndVerdictSkipACancelledRun
  );

  // regression: verify-evidence-masks-required-verdict
  test(
    'the required gate is the full verdict on every trigger, never publication',
    requiredGateIsTheFullVerdictOnEveryTrigger
  );
});
