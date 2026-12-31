// @io-wall-ok network clock
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { requireRecord } from './checked-json';
import { stepsIn } from './workflow-shape';

isolateGitFixtures();

const ROOT = join(import.meta.dirname, '../../../..');

// regression: integrity-checkout-stall-spent-the-release-budget
test('release checkout aborts a silent git fetch stall so the retry can finish inside the budget', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(ROOT, '.github/workflows/deploy-web.yml'), 'utf8')
    ),
    'deploy workflow'
  );
  const env = requireRecord(deploy['env'], 'deploy workflow env');
  expect(env['GIT_HTTP_LOW_SPEED_LIMIT']).toBe('1000');
  expect(env['GIT_HTTP_LOW_SPEED_TIME']).toBe('20');

  const cache = join(ROOT, '.cache');
  mkdirSync(cache, { recursive: true });
  const fixture = mkdtempSync(join(cache, 'release-checkout-stall-'));
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      return new Promise(() => {});
    },
  });
  try {
    expect(spawnSync('git', ['init', '-q'], { cwd: fixture }).status).toBe(0);
    const started = Date.now();
    const stalled = spawnSync(
      'git',
      [
        'fetch',
        '--depth=1',
        `http://127.0.0.1:${String(server.port)}/repo`,
        'HEAD',
      ],
      {
        cwd: fixture,
        env: {
          ...process.env,
          GIT_HTTP_LOW_SPEED_LIMIT: '1000',
          GIT_HTTP_LOW_SPEED_TIME: '2',
        },
        timeout: 8_000,
      }
    );
    expect(stalled.status).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(6_000);
    expect(stalled.stderr.toString()).toMatch(/too slow/i);
  } finally {
    server.stop(true);
    removeTree(fixture, { whenLocked: 'leave' });
  }
});

// regression: data-checkout-blob-stall-spent-the-release-budget
// regression: integrity-checkout-slow-fetch-spent-the-release-budget
test.each([
  ['deploy-web.yml', 'release-promote'],
  ['verify-release-integrity.yml', 'release-integrity'],
  ['repair-rollback.yml', 'deploy-rollback'],
  ['repair-production.yml', 'recovery'],
  ['verify-recovery.yml', 'confirm-rollback'],
] as const)('%s uses a pinned, non-persisting checkout for %s', (file, id) => {
  const workflow = requireRecord(
    Bun.YAML.parse(readFileSync(join(ROOT, '.github/workflows', file), 'utf8')),
    file
  );
  const jobs = requireRecord(workflow['jobs'], 'jobs');
  const checkout = stepsIn(jobs[id], id).find((step) =>
    step.uses?.startsWith('actions/checkout@')
  );
  expect(checkout?.uses).toMatch(/^actions\/checkout@[a-f0-9]{40}$/);
  expect(checkout?.with?.['persist-credentials']).toBe(false);
  expect(checkout?.with?.['filter']).toBeUndefined();
});

// regression: rollback-needs-a-working-main
test.each(['rollback', 'promote', 'recover'])(
  'production %s script runs under Node with no workspace dependencies',
  (script) => {
    const result = Bun.spawnSync(
      [
        'node',
        '--permission',
        `--allow-fs-read=${ROOT}/product/infrastructure/infra-server`,
        join(ROOT, `product/infrastructure/infra-server/scripts/${script}.ts`),
      ],
      {
        cwd: ROOT,
        env: {
          PATH: process.env['PATH'],
          GITHUB_ACTIONS: 'false',
          GITHUB_REPOSITORY: 'example/test',
          GITHUB_WORKFLOW_REF: 'example/test',
        },
        stdout: 'pipe',
        stderr: 'pipe',
      }
    );
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toString()).toMatch(
      /Deploy Web workflow on main|Repair Rollback workflow on main|production smoke run on main/
    );
  }
);

test('promotion refuses a previous deployment sequence before opening credentials', () => {
  const result = Bun.spawnSync(
    [
      'node',
      join(ROOT, 'product/infrastructure/infra-server/scripts/promote.ts'),
    ],
    {
      cwd: ROOT,
      env: {
        PATH: process.env['PATH'],
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'example/test',
        GITHUB_REF: 'refs/heads/main',
        GITHUB_WORKFLOW_REF:
          'example/test/.github/workflows/deploy-web.yml@refs/heads/main',
        GITHUB_EVENT_NAME: 'push',
        GITHUB_RUN_NUMBER: '1',
        RELEASE_SEQUENCE: '1',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    }
  );
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain(
    'Production data was not published by this deployment'
  );
});
