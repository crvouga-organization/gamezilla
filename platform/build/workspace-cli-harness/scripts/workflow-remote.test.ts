import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseJunit } from '@product/test-world-harness/junit-cases';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  ALLOWED_PULL_REQUEST_SECRET as legacyPrSecret,
  RELEASE_CEILING_SECONDS as legacyReleaseBudget,
} from './factory-limits';
import { governanceInvariantViolations } from './governance-violations';
import { jsonField, jsonRecordField, jsonString } from './json-fields';
import { manifestTypecheckErrors } from './verify-pr-preflight';
import { WORKFLOW_DISPATCH } from './workflow-remote';
import {
  type Fixture,
  isFixtureRecord,
  readYamlFixture,
  valueAt,
} from './yaml-fixture';

const WORKFLOWS = join(import.meta.dirname, '../../../../.github/workflows');

const deployWorkflow = () => readYamlFixture(join(WORKFLOWS, 'deploy.yml'));

function stepsOf(workflow: Fixture, job: string): Fixture[] {
  const steps = valueAt(workflow, 'jobs', job, 'steps');
  return Array.isArray(steps) ? steps.filter(isFixtureRecord) : [];
}

function releaseKeepsNewestPendingCommit(): void {
  const deploy = deployWorkflow();
  expect(Object.keys(jsonRecordField(deploy, 'on') ?? {})).toEqual([
    'push',
    'workflow_dispatch',
  ]);
  expect(valueAt(deploy, 'on', 'push')).toEqual({ branches: ['main'] });
  expect(valueAt(deploy, 'concurrency')).toBeUndefined();
  const jobs = jsonRecordField(deploy, 'jobs') ?? {};
  expect(Object.keys(jobs)).toEqual([
    'release-build',
    'release-integrity',
    'release-promote',
    'release-promote-migration',
    'release-data',
    'release-companion-audio',
    'release-indexes',
    'release-recover',
    'deploy-rollback',
  ]);
  expect(valueAt(deploy, 'jobs', 'release-build', 'concurrency')).toEqual({
    group: 'release-build-${{ github.sha }}',
    'cancel-in-progress': false,
  });
  for (const id of [
    'release-promote',
    'release-promote-migration',
    'deploy-rollback',
    'release-recover',
  ]) {
    expect(valueAt(deploy, 'jobs', id, 'concurrency'), id).toEqual({
      group: 'deploy-promote',
      'cancel-in-progress': false,
      queue: 'max',
    });
  }
  for (const job of Object.values(jobs)) {
    expect(jsonField(job, 'environment')).toBe('production');
    expect(jsonField(job, 'uses')).toBeUndefined();
  }
}

function dispatchRollsBackWithoutMain(): void {
  const deploy = deployWorkflow();
  const inputs =
    jsonRecordField(valueAt(deploy, 'on', 'workflow_dispatch'), 'inputs') ?? {};
  expect(inputs['rollback']).toMatchObject({
    type: 'boolean',
    default: false,
  });
  expect(inputs['version_id']).toMatchObject({ type: 'string', default: '' });
  expect(valueAt(deploy, 'jobs', 'release-build', 'if')).toContain(
    '!inputs.rollback'
  );
  expect(valueAt(deploy, 'jobs', 'deploy-rollback', 'if')).toBe(
    "github.ref == 'refs/heads/main' && inputs.rollback"
  );
  const rollback = stepsOf(deploy, 'deploy-rollback');
  const uses = rollback.map((step) => jsonString(step['uses']) ?? '');
  expect(uses.some((u) => u.startsWith('./'))).toBe(false);
  expect(
    rollback.some((step) => /\bbun\b/.test(jsonString(step['run']) ?? ''))
  ).toBe(false);
  const checkout = rollback.find((step) =>
    jsonString(step['uses'])?.startsWith('actions/checkout@')
  );
  expect(valueAt(checkout, 'with', 'sparse-checkout')).toContain(
    'product/infrastructure/infra-server/scripts/rollback.ts'
  );
  const run = rollback.find((step) =>
    jsonString(step['run'])?.includes('rollback.ts')
  );
  expect(run?.['run']).toBe('node product/infrastructure/infra-server/scripts/rollback.ts');
  expect(valueAt(run, 'env', 'VERSION_ID')).toBe('${{ inputs.version_id }}');
  expect(deploy['run-name']).toStartWith(
    "Release · ${{ inputs.rollback && 'rollback' || "
  );
}

describe('WORKFLOW_DISPATCH', () => {
  test('health follows the checkout; deploy ships main', () => {
    expect(WORKFLOW_DISPATCH.health).toEqual({
      workflow: 'health.yml',
      sync: 'branch',
      inputs: {},
    });
    expect(WORKFLOW_DISPATCH.deploy).toEqual({
      workflow: 'deploy.yml',
      sync: 'trunk',
      inputs: {},
    });
  });

  test('workflow jobs call the local runners', () => {
    const health = readFileSync(join(WORKFLOWS, 'health.yml'), 'utf8');
    const deploy = readFileSync(join(WORKFLOWS, 'deploy.yml'), 'utf8');
    expect(health).toContain('run: bun run health:local');
    expect(health).not.toContain('run: bun run health\n');
    expect(deploy).toMatch(
      /^\s+run: (timeout .* )?bun run deploy:local build$/m
    );
    expect(deploy).toMatch(
      /^\s+run: (timeout .* )?bun run deploy:local full$/m
    );
    expect(deploy).not.toContain('run: bun run deploy\n');
  });

  // regression: release-pending-merges-replaced
  test(
    'Release keeps the newest pending commit without interrupting an active deployment',
    releaseKeepsNewestPendingCommit
  );

  // regression: rollback-needs-a-working-main
  test(
    'a dispatch rolls back without installing or building main',
    dispatchRollsBackWithoutMain
  );
});

test('release indexes stay off the promotion path and leave cancellations to the watchdog', () => {
  const deploy = deployWorkflow();
  expect(valueAt(deploy, 'jobs', 'release-data', 'needs')).toEqual([
    'release-integrity',
  ]);
  for (const job of ['release-promote', 'release-promote-migration']) {
    expect(valueAt(deploy, 'jobs', job, 'needs')).toEqual([
      'release-integrity',
      'release-build',
      'release-data',
    ]);
  }
  expect(valueAt(deploy, 'jobs', 'release-indexes', 'needs')).toEqual([
    'release-build',
    'release-data',
  ]);
  expect(
    valueAt(deploy, 'jobs', 'release-indexes', 'permissions', 'actions')
  ).toBe('read');
  expect(
    stepsOf(deploy, 'release-indexes').some((step) =>
      jsonString(step['run'])?.includes('ci-watchdog-cli')
    )
  ).toBe(false);
  const monitors = readYamlFixture(join(WORKFLOWS, 'monitors.yml'));
  expect(valueAt(monitors, 'on', 'schedule')).toEqual([
    { cron: '*/15 * * * *' },
  ]);
  expect(
    valueAt(monitors, 'jobs', 'monitors-ci-reconcile', 'permissions', 'actions')
  ).toBe('write');
});

test('incident closure requires positive monitoring results even when evidence collection tolerates an error', () => {
  const health = readYamlFixture(join(WORKFLOWS, 'health.yml'));
  const steps = stepsOf(health, 'health-objectives');
  const sync = steps.find((step) =>
    jsonString(step['run'])?.includes('slo-failure-issues.ts')
  );
  if (!sync) throw new Error('Missing SLO issue synchronization');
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
  const conditions = Object.keys(commands)
    .map((id) => 'steps.' + id + ".outcome == 'success'")
    .join(' && ');
  expect(valueAt(sync, 'env', 'SLO_RECOVERY_CONFIRMED')).toBe(
    `\${{ inputs.spec == '' && needs.health-prd.result == 'success' && ${conditions} }}`
  );
});

test('the UI check has a separate time budget and accepts only current-attempt PR or queue evidence', () => {
  const ui = readYamlFixture(join(WORKFLOWS, 'ui-quality.yml'));
  const budget = readYamlFixture(join(import.meta.dir, '../ci-budgets.json'));
  expect(valueAt(budget, 'stages', 'ui_quality', 'stopSeconds')).toBe(1140);
  expect(valueAt(budget, 'stages', 'ui_quality', 'workflows')).toEqual([
    { file: 'ui-quality.yml' },
  ]);
  const repository = readFileSync(
    join(
      import.meta.dir,
      '../../../../product/infrastructure/infra-shared/tofu/modules/repository/main.tf'
    ),
    'utf8'
  );
  expect(repository).toMatch(
    /context\s*=\s*"ui-quality:report"\s+integration_id\s*=\s*15368\s*\}/
  );
  expect(repository).toMatch(
    /for_each\s*=\s*var\.factory_attestor_app_id != null \? \[var\.factory_attestor_app_id\] : \[\][\s\S]*?context\s*=\s*"factory\/merge"\s+integration_id\s*=\s*required_check\.value\s*\}/
  );
  expect(valueAt(ui, 'jobs', 'ui-quality-report', 'name')).toBe(
    'ui-quality:report'
  );
});

test('the UI report verifies every prepared scenario for PRs and merge groups', () => {
  const ui = readYamlFixture(join(WORKFLOWS, 'ui-quality.yml'));
  const types = valueAt(ui, 'on', 'merge_group', 'types');
  expect(types).toEqual(['checks_requested']);
  expect(valueAt(ui, 'on', 'pull_request', 'branches')).toEqual(['main']);
  const event =
    "github.event_name == 'pull_request' || github.event_name == 'merge_group'";
  expect(valueAt(ui, 'env', 'UICLIP_SCOPE')).toBe(
    '${{ (' + event + ") && 'all' || inputs.scope || 'screens' }}"
  );
  const prepare = stepsOf(ui, 'ui-quality-prepare').map((step) => step['run']);
  expect(prepare).toContain('bun run storybook:build');
  expect(prepare.join('\n')).toContain(
    'bun run product/developer-tools/storybook-harness/scripts/storybook-coverage.ts'
  );
  const report = stepsOf(ui, 'ui-quality-report');
  expect(
    valueAt(ui, 'jobs', 'ui-quality-prepare', 'outputs', 'inventory')
  ).toBe('${{ steps.size.outputs.inventory }}');
  const merge = report.find(
    (step) => step['name'] === 'Merge shards and publish UI quality summary'
  );
  if (!merge) throw new Error('Missing UI report');
  expect(valueAt(merge, 'env', 'INVENTORY')).toBe(
    '${{ needs.ui-quality-prepare.outputs.inventory }}'
  );
  expect(merge['run']).toContain('--expected-inventory "$INVENTORY"');
  const title =
    'Verify all stories for ${{ github.event_name }} at ${{ github.sha }}';
  const proof = report.find((step) => step['name'] === title);
  if (!proof) throw new Error('Missing check of UI audit scope');
  expect(proof['if']).toBe(event);
  const body = jsonString(proof['run']);
  for (const token of [
    'git rev-parse HEAD',
    '"$GITHUB_SHA"',
    '"$UICLIP_SCOPE" == all',
    '-z "$UICLIP_PATTERN"',
    'ui-quality-shard-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$i/shard-$i.json',
  ])
    expect(body).toContain(token);
});

function artifactAdmission(
  root: string,
  digest: string,
  patch: Record<string, unknown>,
  attestor = '40'
) {
  const last = stepsOf(deployWorkflow(), 'release-integrity').at(-1);
  const script = jsonString(last?.['run']);
  if (!script || !script.includes('factory%2Fartifact'))
    throw new Error('Missing signed artifact admission');
  expect(last?.['if']).toBeUndefined();
  expect(valueAt(last, 'env', 'RECORD_SHA256')).toBe(
    '${{ needs.release-build.outputs.record_sha256 }}'
  );
  const head = 'a'.repeat(40);
  const run = {
    app: { id: 40 },
    name: 'factory/artifact',
    external_id: 'sha256:' + digest,
    head_sha: head,
    status: 'completed',
    conclusion: 'success',
    ...patch,
  };
  const mock = `timeout() {
 [[ "$1 $2 $3 $4" == "15 gh api repos/o/r/commits/$GITHUB_SHA/check-runs?check_name=factory%2Fartifact&filter=latest" ]] || return 1
 jq -cn --argjson run "$CHECK" '{total_count:1,check_runs:[({completed_at:(now | todateiso8601)} + $run)]}'
 }`;
  const env = {
    PATH: process.env['PATH'],
    ATTESTOR: attestor,
    CHECK: JSON.stringify(run),
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_SHA: head,
    RUNNER_TEMP: root,
    RECORD_SHA256: digest,
  };
  return spawnSync(
    'bash',
    ['--noprofile', '--norc', '-c', `${mock}\n${script}`],
    { env }
  ).status;
}

test('a production verdict for the commit cannot approve a substituted build record', () => {
  const root = mkdtempSync(join(tmpdir(), 'factory-approval-'));
  try {
    mkdirSync(join(root, 'release-version'));
    const file = join(root, 'release-version/release-upload.json');
    const body = '{"record":1}';
    const digest = createHash('sha256').update(body).digest('hex');
    const check = (patch: Record<string, unknown>, attestor?: string) =>
      artifactAdmission(root, digest, patch, attestor);
    writeFileSync(file, body);
    expect([check({}), check({}, ''), check({}, '15368')]).toEqual([0, 0, 1]);
    for (const patch of [
      { name: 'factory/production' },
      { external_id: null },
      { external_id: 'sha256:' + 'b'.repeat(64) },
      { app: { id: 15368 } },
      { conclusion: 'skipped' },
      { completed_at: '2000-01-01T00:00:00Z' },
    ])
      expect(check(patch)).toBe(1);
    writeFileSync(file, '{"record":2}');
    expect([check({}), check({}, '')]).toEqual([1, 1]);
  } finally {
    removeTree(root);
  }
});

test('run the independent merge evidence rejection suite as a required CI contract', () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-merge-contract-'));
  try {
    const report = join(dir, 'cases.xml');
    const result = spawnSync(
      process.execPath,
      [
        'test',
        '--reporter=junit',
        '--reporter-outfile=' + report,
        './factory-merge-evidence.test.ts',
        './factory-ui-evidence.test.ts',
        '../../../../product/developer-tools/ui-quality-harness/tests/experience-ci.test.ts',
        './critical-preload.test.ts',
      ],
      {
        cwd: join(import.meta.dirname, '../../../../product/developer-tools/test-world-harness/scripts'),
        timeout: 15000,
        encoding: 'utf8',
      }
    );
    expect(result.status, result.stderr).toBe(0);
    const cases = parseJunit(readFileSync(report, 'utf8'));
    for (const name of [
      'full independent verification binds the ordered queue or exact PR integration result',
      'reject stale or partial membership, changed risks and conflicts of interest',
      'a superseded, dismissed or unresolved approval cannot authorize the integration',
      'missed reruns, wrong issuers, stale verdicts and partial UI jobs block progression',
      'reject transferred or weakened coverage despite a reported successful gate',
      'a full audit binds the PR head and tested merge result or exact queue revision',
      'same-name manual reports, other repositories and stale attempts cannot qualify',
      'missing, duplicate, skipped and mixed-attempt UI evidence is rejected',
      'automatic UI events require smoke or a reproducible seeded sweep',
      'the UI report rejects missing, stale, reclassified or tampered experience evidence',
      'instrumentation requires the original manifest and source bytes for every measured import',
      'execution counters are attributed only to the original source positions and counter identities',
      'the exact critical manifest cannot conceal extra commands or lifecycle hooks',
    ]) {
      const matches = cases.filter((item) => item.name === name);
      const statuses = matches.map((item) => item.status);
      expect(statuses, name).toEqual(['passed']);
    }
  } finally {
    removeTree(dir);
  }
}, 20000);

test('the former cache credential exception and ten-minute release budget are rejected', () => {
  const path = 'platform/build/workspace-cli-harness/ci-budgets.json';
  const budgets = readFileSync(
    join(import.meta.dirname, '../ci-budgets.json'),
    'utf8'
  );
  expect(governanceInvariantViolations({ [path]: budgets })).toEqual([]);
  for (const seconds of [301, legacyReleaseBudget]) {
    const changed = budgets
      .replace('"release": 300', '"release": ' + String(seconds))
      .replace(
        /("release": \{[\s\S]*?"ceilingSeconds": )300/,
        '$1' + String(seconds)
      );
    const issues = governanceInvariantViolations({ [path]: changed });
    expect(issues).toContain(path + ' mandatedMaxSeconds.release exceeds 300');
    expect(issues).toContain(
      path + ' stages.release.ceilingSeconds exceeds 300'
    );
  }
  const workflow =
    'on: pull_request\njobs:\n  check:\n    env:\n      CACHE: ${{ secrets.' +
    legacyPrSecret +
    ' }}';
  expect(
    governanceInvariantViolations({
      '.github/workflows/fixture.yml': workflow,
    }).join(' ')
  ).toContain('references secrets');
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

test('the package typecheck command must run the compiler and preserve its exit status', () => {
  const path = 'product/play/game-session-shared/package.json';
  const command =
    'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';
  const check = (tc: string) =>
    manifestTypecheckErrors(
      path,
      JSON.stringify({
        scripts: { tc },
        devDependencies: { '@typescript/native': 'catalog:' },
      })
    );
  expect(check(command)).toEqual([]);
  for (const fake of [
    'echo ' + command,
    command + ' || true',
    command + ' --noCheck',
    '',
  ])
    expect(check(fake).length).toBeGreaterThan(0);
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

test('PR tokens stay in pre-checkout API steps and UI comments need trusted main dispatch', () => {
  for (const file of ['ui-quality.yml', 'verify-pr.yml']) {
    const path = '.github/workflows/' + file;
    const source = readFileSync(join(WORKFLOWS, file), 'utf8');
    const check = (text: string) =>
      governanceInvariantViolations({ [path]: text });
    expect(check(source)).toEqual([]);
    for (const unsafe of [
      source.replace('env:\n', 'env:\n  GH_TOKEN: ${{ github.token }}\n'),
      source.replace('contents: read', 'contents: write'),
      source.replace('id: budget', 'id: checkout'),
      source.replace('env:\n', 'env:\n  CONTEXT: ${{ toJSON(github) }}\n'),
      source.replace('env:\n', "env:\n  ACCESS: ${{ github['token'] }}\n"),
    ])
      expect(check(unsafe).length).toBeGreaterThan(0);
    if (file === 'ui-quality.yml')
      expect(
        check(
          source.replace(
            "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.pr_number != ''",
            'always()'
          )
        ).length
      ).toBeGreaterThan(0);
  }
});
