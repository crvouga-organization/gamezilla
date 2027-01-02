import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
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
  expect(valueAt(deploy, 'jobs', 'release-promote', 'needs')).toBeUndefined();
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
  expect(valueAt(deploy, 'jobs', 'release-build', 'concurrency', 'group')).toBe(
    'release-build-${{ github.sha }}'
  );
  expect(
    valueAt(deploy, 'jobs', 'release-promote', 'concurrency')
  ).toMatchObject({
    group: 'deploy-promote',
    'cancel-in-progress': false,
    queue: 'max',
  });
});

test('a merge never waits for an older build, and the writer picks the release to publish', () => {
  const deploy = deployWorkflow();
  expect(valueAt(deploy, 'jobs', 'release-build', 'concurrency')).toEqual({
    group: 'release-build-${{ github.sha }}',
    'cancel-in-progress': false,
  });
  const writer = stepsOf(deploy, 'release-promote');
  expect(JSON.stringify(writer)).not.toContain('actions/runs');
  expect(writer.find((step) => step['id'] === 'desired')?.['run']).toContain(
    'promote.ts select'
  );
  expect(writer.find((step) => step['id'] === 'data')?.['if']).toContain(
    'desired.outputs.publish'
  );
});

test('the writer uses bundled commands without reinstalling the workspace or downloading the public web archive', () => {
  const writer = stepsOf(deployWorkflow(), 'release-promote');
  expect(JSON.stringify(writer)).not.toMatch(
    /bun install|web.tar.zst|materialize-product-identity/
  );
});

test('a public archive failure is reported but the completed handoff remains ready', () => {
  const deploy = deployWorkflow();
  const build = valueAt(deploy, 'jobs', 'release-build');
  expect(JSON.stringify(build)).not.toContain('continue-on-error');
  const names = stepsOf(deploy, 'release-build').map((step) =>
    String(step['name'])
  );
  const handoff = names.findIndex((name) => name.startsWith('Hand the'));
  expect(handoff).toBeGreaterThan(0);
  expect(names.findIndex((name) => name.startsWith('Archive'))).toBeGreaterThan(
    handoff
  );
  const writer = stepsOf(deploy, 'release-promote');
  const waited = writer.findIndex((step) => step['id'] === 'built');
  expect(writer[waited]?.['run']).toContain('await-release.ts');
  for (const step of writer.slice(waited + 1))
    expect(step['if']).toMatch(
      /^steps\.(?:built\.outputs\.artifact_id != ''|desired\.outputs\.publish == 'true'|data\.outputs\.data == 'applied')$/
    );
});

test('regression verification replays both fidelities with no issue write access', () => {
  const verify = readYamlFixture(
    join(WORKFLOWS, 'verify-regression-testing.yml')
  );
  expect(Object.keys(verify['jobs'] ?? {})).toEqual([
    'regression-testing-replay',
    'regression-testing-localhost',
    'regression-testing-handoff',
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
    'run-id': '${{ github.event.workflow_run.id || inputs.run_id }}',
    pattern:
      'regression-evidence-${{ github.event.workflow_run.run_attempt || inputs.attempt }}-*',
  });
  expect(steps[0]?.['if']).toBe("github.event_name == 'workflow_dispatch'");
  for (const guard of [
    '.path == ".github/workflows/verify-regression-testing.yml"',
    '.head_repository.full_name == $repo',
    '.head_branch == "main"',
    '.head_sha == $sha',
  ])
    expect(steps[0]?.['run']).toContain(guard);
  expect(steps.at(-2)?.['run']).toContain('.sha == $sha and .url == $url');
  expect(steps.at(-1)?.['run']).toContain('exploratory-findings.ts resolve');
});

test.each([
  ['no evidence', [], 1, 'No finding was resolved or reopened'],
  ['evidence of this run', [{ sha: 'abc', url: 'run' }], 0, ''],
  ['evidence of another commit', [{ sha: 'def', url: 'run' }], 1, ''],
] as const)(
  'a regression run that left %s exits with the right answer',
  (_, files, code, said) => {
    const ops = readYamlFixture(join(WORKFLOWS, 'ops-regression-findings.yml'));
    const bind = jsonString(
      stepsOf(ops, 'regression-testing-resolve').at(-2)?.['run']
    );
    const temp = mkdtempSync(join(tmpdir(), 'regression-evidence-'));
    try {
      mkdirSync(join(temp, 'regression-evidence'));
      for (const [index, file] of files.entries())
        writeFileSync(
          join(temp, 'regression-evidence', `${String(index)}.json`),
          JSON.stringify(file)
        );
      const done = Bun.spawnSync(
        ['bash', '-eo', 'pipefail', '-c', bind ?? ''],
        {
          env: {
            ...process.env,
            RUNNER_TEMP: temp,
            SOURCE_SHA: 'abc',
            SOURCE_URL: 'run',
          },
        }
      );
      expect(done.exitCode).toBe(code);
      expect(done.stdout.toString()).toContain(said);
    } finally {
      removeTree(temp, { whenLocked: 'leave' });
    }
  }
);

test.each([
  ['regression', 'regression-testing-resolve'],
  ['exploratory', 'report'],
])('a dispatched %s run starts its own findings workflow', (kind, reader) => {
  const verify = readYamlFixture(join(WORKFLOWS, `verify-${kind}-testing.yml`));
  const ops = readYamlFixture(join(WORKFLOWS, `ops-${kind}-findings.yml`));
  const job = `${kind}-testing-handoff`;
  expect(valueAt(verify, 'jobs', job, 'permissions')).toEqual({
    actions: 'write',
  });
  expect(valueAt(verify, 'jobs', job, 'if')).toContain(
    "github.event_name == 'workflow_dispatch'"
  );
  expect(valueAt(ops, 'jobs', reader, 'if')).not.toContain(
    "workflow_run.event == 'workflow_dispatch'"
  );
  const check = stepsOf(ops, reader)[0];
  expect(check?.['if']).toBe("github.event_name == 'workflow_dispatch'");
  expect(check?.['run']).toContain(
    `.path == ".github/workflows/verify-${kind}-testing.yml"`
  );
  const command = jsonString(stepsOf(verify, job)[0]?.['run']) ?? '';
  expect(command).toContain(`ops-${kind}-findings.yml --ref main`);
  const sent = [...command.matchAll(/-f (\w+)=/g)].map((match) => match[1]);
  const inputs = valueAt(ops, 'on', 'workflow_dispatch', 'inputs');
  expect(sent).toEqual(Object.keys(inputs ?? {}));
});

// regression: outside-probes-skip-every-other-slice
test('outside probes run on their own five-minute schedule', () => {
  const availability = readYamlFixture(
    join(WORKFLOWS, 'verify-availability.yml')
  );
  expect(valueAt(availability, 'on', 'schedule')).toEqual([
    { cron: '4-59/5 * * * *' },
  ]);
  expect(JSON.stringify(availability)).not.toContain('FACTORY_ENABLED');
  const job = 'monitors-outside-probes';
  expect(valueAt(availability, 'jobs', job, 'needs')).toBeUndefined();
  expect(valueAt(availability, 'jobs', job, 'if')).toBe(
    "github.ref == 'refs/heads/main'"
  );
  expect(JSON.stringify(stepsOf(availability, job))).toContain(
    'outside-probes.ts --env prd'
  );
});

const NEXT_ROUND = 'monitors-next-round';

function nextRound(newest: string) {
  const script = stepsOf(
    readYamlFixture(join(WORKFLOWS, 'verify-availability.yml')),
    NEXT_ROUND
  )
    .map((step) => step['run'])
    .join('\n');
  const commands = `
gh() {
  case "$1 $2" in
    'run view') echo 0 ;;
    'run list') echo ${newest} ;;
    *) echo "started $*" ;;
  esac
}
sleep() { echo "waited $1"; }
`;
  const ran = Bun.spawnSync(['bash', '-c', commands + script], {
    env: { PATH: process.env['PATH'], RUN_ID: '20' },
  });
  expect(ran.exitCode).toBe(0);
  return ran.stdout.toString().trim();
}

// regression: outside-probes-stop-when-schedules-do-not-fire
test('a finished probe round starts the next one without a GitHub schedule', () => {
  const availability = readYamlFixture(
    join(WORKFLOWS, 'verify-availability.yml')
  );
  expect(valueAt(availability, 'jobs', NEXT_ROUND, 'needs')).toBe(
    'monitors-outside-probes'
  );
  expect(valueAt(availability, 'jobs', NEXT_ROUND, 'if')).toBe(
    "!cancelled() && github.ref == 'refs/heads/main'"
  );
  expect(valueAt(availability, 'jobs', NEXT_ROUND, 'environment')).toEqual({
    name: 'factory-clock',
    deployment: false,
  });
  expect(nextRound('20')).toBe(
    'started workflow run verify-availability.yml --ref main'
  );
  expect(nextRound('21')).toBe('Run 21 keeps the cadence.');
});

test('scheduled and dispatched probe rounds resume idle sweeps independently of the next probe', () => {
  const workflow = readYamlFixture(join(WORKFLOWS, 'verify-availability.yml'));
  const step = stepsOf(workflow, NEXT_ROUND).find(
    (entry) =>
      entry['name'] ===
      'Resume overdue failure reporting and verification sweeps'
  );
  expect(step?.['if']).toBe('!cancelled()');
  const script = jsonString(step?.['run']);
  const commands = `
gh() {
  case "$1 $2 $4" in
    'run list ops-failure-reconciliation.yml') echo true ;;
    'run list ops-resume-verification.yml') echo false ;;
    *) echo "$*" ;;
  esac
}
`;
  const ran = Bun.spawnSync(['bash', '-c', commands + script]);
  expect(ran.exitCode).toBe(0);
  expect(ran.stdout.toString().trim()).toBe(
    'workflow run ops-failure-reconciliation.yml --ref main'
  );
});
