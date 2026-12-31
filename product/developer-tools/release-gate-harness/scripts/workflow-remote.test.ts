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
import { WORKFLOW_DISPATCH } from './workflow-remote';

const WORKFLOWS = join(import.meta.dirname, '../../../../.github/workflows');

const deployWorkflow = () => readYamlFixture(join(WORKFLOWS, 'deploy.yml'));

function stepsOf(workflow: Fixture, job: string): Fixture[] {
  const steps = valueAt(workflow, 'jobs', job, 'steps');
  return Array.isArray(steps) ? steps.filter(isFixtureRecord) : [];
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
});
// regression: release-pending-merges-replaced
// regression: release-serialized-whole-pipeline
test('delivery requires only build and production writes', () => {
  const deploy = deployWorkflow();
  expect(Object.keys(deploy['jobs'] ?? {}).sort()).toEqual([
    'deploy-rollback',
    'release-build',
    'release-promote',
  ]);
  expect(valueAt(deploy, 'jobs', 'release-promote', 'needs')).toBe(
    'release-build'
  );
  const text = readFileSync(join(WORKFLOWS, 'deploy.yml'), 'utf8');
  expect(text).not.toMatch(
    /factory|verify:|check-runs|smoke|needs:.*integrity/i
  );
  expect(text).toContain('release.ts build');
  expect(text).toContain('scripts/promote.ts');
  expect(readFileSync(join(WORKFLOWS, 'live-journeys.yml'), 'utf8')).toContain(
    'bun run health:local'
  );
});
test('incident closure requires positive monitoring results even when evidence collection tolerates an error', () => {
  const health = readYamlFixture(join(WORKFLOWS, 'health.yml'));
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
