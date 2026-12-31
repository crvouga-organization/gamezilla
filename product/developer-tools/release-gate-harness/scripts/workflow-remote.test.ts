import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { governanceInvariantViolations } from '@platform/workspace-cli-harness/governance-violations';
import { jsonString } from '@platform/workspace-cli-harness/json-fields';
import {
  type Fixture,
  isFixtureRecord,
  readYamlFixture,
  valueAt,
} from '@platform/workspace-cli-harness/yaml-fixture';
import { remoteRequest, WORKFLOW_DISPATCH } from './workflow-remote';

const WORKFLOWS = join(import.meta.dirname, '../../../../.github/workflows');

const deployWorkflow = () => readYamlFixture(join(WORKFLOWS, 'deploy-web.yml'));

function stepsOf(workflow: Fixture, job: string): Fixture[] {
  const steps = valueAt(workflow, 'jobs', job, 'steps');
  return Array.isArray(steps) ? steps.filter(isFixtureRecord) : [];
}
describe('WORKFLOW_DISPATCH', () => {
  test('health follows the checkout; deploy ships main', () => {
    expect(WORKFLOW_DISPATCH.health).toEqual({
      workflow: 'verify-health.yml',
      sync: 'branch',
      inputs: {},
    });
    expect(WORKFLOW_DISPATCH.deploy).toEqual({
      workflow: 'deploy-web.yml',
      sync: 'trunk',
      inputs: {},
    });
  });
});
test('manual rollback dispatch uses its own production workflow and optional Worker version', () => {
  const version = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const manual = ['deploy', '--rollback'];
  expect(remoteRequest(['deploy']).policy).toEqual(WORKFLOW_DISPATCH.deploy);
  expect(remoteRequest(manual).policy).toEqual({
    workflow: 'repair-rollback.yml',
    sync: 'trunk',
    inputs: {},
  });
  expect(
    remoteRequest([...manual, '--version-id', version]).policy.inputs
  ).toEqual({ version_id: version });
  for (const wrong of [
    ['deploy', '--version-id', version],
    ['health', '--rollback'],
    [...manual, '--version-id'],
    [...manual, '--version-id', 'bad'],
    [...manual, '--message', 'abc'],
  ])
    expect(() => remoteRequest(wrong)).toThrow();
  const rollback = readYamlFixture(join(WORKFLOWS, 'repair-rollback.yml'));
  expect(Object.keys(rollback['on'] ?? {})).toEqual(['workflow_dispatch']);
  expect(Object.keys(rollback['jobs'] ?? {})).toEqual(['deploy-rollback']);
  expect(valueAt(rollback, 'jobs', 'deploy-rollback', 'concurrency')).toEqual(
    valueAt(deployWorkflow(), 'jobs', 'release-promote', 'concurrency')
  );
});
// regression: release-pending-merges-replaced
// regression: release-serialized-whole-pipeline
test('delivery requires only build and production writes', () => {
  const deploy = deployWorkflow();
  expect(Object.keys(deploy['jobs'] ?? {}).sort()).toEqual([
    'release-build',
    'release-promote',
  ]);
  expect(valueAt(deploy, 'jobs', 'release-promote', 'needs')).toBe(
    'release-build'
  );
  const text = readFileSync(join(WORKFLOWS, 'deploy-web.yml'), 'utf8');
  expect(text).not.toMatch(
    /factory|verify:|check-runs|smoke|needs:.*integrity/i
  );
  expect(text).toContain('release.ts build');
  expect(text).toContain('scripts/promote.ts');
  expect(
    readFileSync(join(WORKFLOWS, 'verify-live-journeys.yml'), 'utf8')
  ).toContain('bun run health:local');
});
test('incident closure requires positive monitoring results even when evidence collection tolerates an error', () => {
  const health = readYamlFixture(join(WORKFLOWS, 'verify-health.yml'));
  const steps = stepsOf(health, 'health-objectives');
  const commands = {
    hygiene: 'health-db-hygiene.ts',
    cost: 'cost-efficiency.ts',
    objectives: 'health:objectives',
    evidence: 'health-alerts.ts',
    alerts: 'eval-prod-alerts.ts',
  };
  for (const [id, command] of Object.entries(commands)) {
    const match = steps.filter((step) => step['id'] === id);
    expect(match).toHaveLength(1);
    expect(jsonString(match[0]?.['run'])).toContain(command);
  }
  expect(steps.find((step) => step['id'] === 'alerts')?.['run']).toContain(
    '--fail-on-alerts'
  );
  expect(JSON.stringify(health)).not.toContain('issues":"write');
});

test('CI refuses a contract task that drops strict error handling, tests, or critical coverage', () => {
  const path = 'mise-tasks/ci-contracts';
  const task = readFileSync(
    join(import.meta.dirname, '../../../..', path),
    'utf8'
  );
  expect(governanceInvariantViolations({ [path]: task })).toEqual([]);
  for (const removed of [
    'set -euo pipefail',
    'bun test',
    'verify-coverage.ts --critical',
  ]) {
    expect(
      governanceInvariantViolations({ [path]: task.replace(removed, '') }).join(
        ' '
      ),
      removed
    ).toContain('CI contracts');
  }
});

test('review workflows cannot inherit credentials or grant write access', () => {
  const check = (source: string) =>
    governanceInvariantViolations({ '.github/workflows/review.yml': source });
  for (const event of [
    'pull_request',
    '[push, pull_request]',
    '{pull_request_target: {}}',
    'pull_request_review',
  ]) {
    const source =
      'on: ' +
      event +
      '\npermissions: {contents: read}\njobs:\n  inspect:\n    runs-on: ubuntu-latest\n';
    expect(check(source)).toEqual([]);
    for (const clause of [
      'secrets: inherit',
      'permissions: write-all',
      'permissions: {contents: write}',
      'env: {GH_TOKEN: "${{ github.token }}"}',
      'env: {TOKEN: "${{ secrets.TOKEN }}"}',
      'env: {TOKEN: "FAST ${{ secrets[\'TOKEN\'] }}"}',
    ])
      expect(check(source + '    ' + clause)).toHaveLength(1);
  }
});

test('only the production mutation uses the production lock', () => {
  const deploy = deployWorkflow();
  expect(deploy['concurrency']).toBeUndefined();
  expect(
    valueAt(deploy, 'jobs', 'release-build', 'concurrency', 'group')
  ).toContain('github.sha');
  expect(
    valueAt(deploy, 'jobs', 'release-promote', 'concurrency')
  ).toMatchObject({
    group: 'deploy-promote',
    'cancel-in-progress': false,
    queue: 'max',
  });
});

type ReadyRun = {
  readonly run_number: number;
  readonly run_attempt: number;
  readonly build?: string;
  readonly handoff?: string;
  readonly artifact?: number;
  readonly writer?: string;
};

function readyFixture(run: ReadyRun) {
  const handoff = {
    name: 'Hand the uploaded version to promotion',
    conclusion: run.handoff ?? 'success',
  };
  return {
    ...run,
    id: run.run_number,
    head_branch: 'main',
    path: '.github/workflows/deploy-web.yml',
    head_repository: { full_name: 'owner/repo' },
    event: 'push',
    jobs: [
      {
        name: 'Build and upload release',
        conclusion: run.build ?? 'success',
        steps: [handoff],
      },
      {
        name: 'Publish schema and switch traffic',
        status: run.writer ?? 'queued',
      },
    ],
    artifacts: [
      {
        name: `release-version-${run.artifact ?? run.run_attempt}`,
        expired: false,
        size_in_bytes: 42,
      },
    ],
  };
}

function readyCheck(runs: readonly ReadyRun[]) {
  const step = stepsOf(deployWorkflow(), 'release-promote')[0];
  const command = jsonString(step?.['run']);
  const result = Bun.spawnSync(
    [
      'bash',
      '-ec',
      `
    GITHUB_OUTPUT=$(mktemp)
    trap 'cat "$GITHUB_OUTPUT"; rm -f "$GITHUB_OUTPUT"' EXIT
    gh() {
      case "$2" in
        */workflows/*) echo "$FAKE_RUNS" ;;
        */runs/*) local rest=\${2#*/runs/}
          jq --argjson id "\${rest%%/*}" '.workflow_runs[] | select(.id == $id)' <<< "$FAKE_RUNS" ;;
        *) exit 1 ;;
      esac
    }
    ${command}
  `,
    ],
    {
      env: {
        PATH: process.env['PATH'],
        FAKE_RUNS: JSON.stringify({ workflow_runs: runs.map(readyFixture) }),
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_RUN_NUMBER: '4',
      },
    }
  );
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return result.stdout.toString();
}

test('a stale writer yields only to a newer completed handoff for the same attempt', () => {
  const pending = [
    { run_number: 3, run_attempt: 1 },
    { run_number: 5, run_attempt: 1, build: 'queued' },
    { run_number: 6, run_attempt: 1, handoff: 'failure' },
    { run_number: 7, run_attempt: 2, artifact: 1 },
    { run_number: 8, run_attempt: 1, writer: 'completed' },
    { run_number: 11, run_attempt: 1, build: 'cancelled' },
  ];
  expect(readyCheck(pending)).not.toContain('superseded=true');
  expect(
    readyCheck([
      ...pending,
      { run_number: 9, run_attempt: 1 },
      { run_number: 10, run_attempt: 1, build: 'queued' },
    ])
  ).toContain('Newer release 9');
});

test('the writer uses bundled commands without reinstalling the workspace or downloading the public web archive', () => {
  const writer = stepsOf(deployWorkflow(), 'release-promote');
  expect(JSON.stringify(writer)).not.toMatch(
    /bun install|web.tar.zst|materialize-product-identity/
  );
  const retention = readYamlFixture(
    join(WORKFLOWS, 'deploy-retained-assets.yml')
  );
  expect(valueAt(retention, 'jobs', 'retain-assets', 'needs')).toBe(
    'candidate'
  );
  expect(JSON.stringify(stepsOf(retention, 'retain-assets'))).toContain(
    'retain-release-assets.ts'
  );
});

test('a public archive failure is reported but the completed handoff remains ready', () => {
  const deploy = deployWorkflow();
  const build = valueAt(deploy, 'jobs', 'release-build');
  expect(JSON.stringify(build)).not.toContain('continue-on-error');
  expect(valueAt(build, 'outputs', 'artifact_id')).toContain(
    "steps.handoff.outcome == 'success'"
  );
  const condition = valueAt(deploy, 'jobs', 'release-promote', 'if');
  expect(condition).toContain('!cancelled()');
  for (const required of ['artifact_id', 'record_sha256', 'data_sha256'])
    expect(condition).toContain(
      `needs.release-build.outputs.${required} != ''`
    );
  const failed = { run_number: 5, run_attempt: 1, build: 'failure' };
  expect(readyCheck([failed])).toContain('superseded=true');
  expect(readyCheck([{ ...failed, handoff: 'failure' }])).not.toContain(
    'superseded=true'
  );
});

test('regression verification replays both fidelities with no issue write access', () => {
  const verify = readYamlFixture(
    join(WORKFLOWS, 'verify-regression-testing.yml')
  );
  expect(Object.keys(verify['jobs'] ?? {})).toEqual([
    'regression-testing-replay',
    'regression-testing-localhost',
  ]);
  expect(JSON.stringify(verify)).not.toMatch(
    /"issues":"write"|exploratory-findings\.ts resolve/
  );
  for (const fidelity of ['replay', 'localhost']) {
    const steps = stepsOf(verify, `regression-testing-${fidelity}`);
    expect(JSON.stringify(steps)).toContain('regression verify');
    const upload = steps.find(
      (step) =>
        valueAt(step, 'with', 'name') ===
        'regression-evidence-${{ github.run_attempt }}-' + fidelity
    );
    expect(upload?.['if']).toBe('always()');
    expect(upload?.['with']).toMatchObject({ 'if-no-files-found': 'error' });
  }
});

test('only the matching regression attempt can resolve or reopen tracked findings', () => {
  const ops = readYamlFixture(join(WORKFLOWS, 'ops-regression-findings.yml'));
  expect(valueAt(ops, 'on', 'workflow_run')).toEqual({
    workflows: ['Verify Regression Testing'],
    branches: ['main'],
    types: ['completed'],
  });
  const job = 'regression-testing-resolve';
  const condition = valueAt(ops, 'jobs', job, 'if');
  for (const guard of [
    'head_repository.full_name == github.repository',
    ".path == '.github/workflows/verify-regression-testing.yml'",
    ".conclusion == 'success'",
    ".conclusion == 'failure'",
  ])
    expect(condition).toContain(guard);
  expect(valueAt(ops, 'jobs', job, 'permissions', 'issues')).toBe('write');
  const steps = stepsOf(ops, job);
  const download = steps.find((step) =>
    jsonString(step['uses'])?.startsWith('actions/download-artifact@')
  );
  expect(download?.['with']).toMatchObject({
    'run-id': '${{ github.event.workflow_run.id }}',
    pattern:
      'regression-evidence-${{ github.event.workflow_run.run_attempt }}-*',
  });
  expect(steps.at(-2)?.['run']).toContain('.sha == $sha and .url == $url');
  expect(steps.at(-1)?.['run']).toContain('exploratory-findings.ts resolve');
});

// regression: outside-probes-skip-every-other-slice
test('outside probes run on their own five-minute schedule', () => {
  const availability = readYamlFixture(
    join(WORKFLOWS, 'verify-availability.yml')
  );
  expect(valueAt(availability, 'on', 'schedule')).toEqual([
    { cron: '4-59/5 * * * *' },
  ]);
  const job = 'monitors-outside-probes';
  expect(valueAt(availability, 'jobs', job, 'needs')).toBeUndefined();
  expect(valueAt(availability, 'jobs', job, 'if')).toBe(
    "github.ref == 'refs/heads/main'"
  );
  expect(JSON.stringify(stepsOf(availability, job))).toContain(
    'outside-probes.ts --env prd'
  );
});
