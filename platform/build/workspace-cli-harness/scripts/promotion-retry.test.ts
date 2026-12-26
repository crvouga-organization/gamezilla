import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { retryPromotion } from './promotion-retry';
import { fieldOf, listItems } from './workflow-yaml';
import { readYamlFixture, valueAt } from './yaml-fixture';

const head = 'a'.repeat(40);
const nowMs = Date.parse('2026-12-21T10:00:00Z');
const run = {
  id: 17,
  head_sha: head,
  head_branch: 'main',
  path: '.github/workflows/deploy.yml',
  event: 'push',
  status: 'completed',
  conclusion: 'failure',
  run_attempt: 1,
  created_at: '2026-12-21T09:55:00Z',
  head_repository: { full_name: 'o/r' },
};
const admission = 'Reserve time for the production operation';
const traffic =
  'Switch traffic to the built version if it is newer than production';
const jobs = [
  'Build and upload release',
  'Check release integrity',
  'Publish release data',
  'Recover production',
  'Promote release',
].map((name, index) => ({
  name,
  id: 20 + index,
  run_id: 17,
  head_sha: head,
  status: 'completed',
  conclusion: index === 4 ? 'failure' : 'success',
  steps:
    index === 4
      ? [
          { name: admission, conclusion: 'failure' },
          { name: traffic, conclusion: 'skipped' },
        ]
      : [],
}));

function replay(
  options: {
    latest?: unknown;
    evidence?: unknown;
    current?: string;
    recheck?: unknown;
    fail?: boolean;
  } = {}
) {
  const writes: string[] = [];
  let reads = 0;
  const first = options.latest ?? run;
  const second = options.recheck ?? run;
  const snapshot = options.evidence ?? { total_count: jobs.length, jobs };
  const gh = (args: readonly string[]) => {
    const path = args[3] ?? '';
    if (args.includes('POST')) {
      writes.push(path);
      if (options.fail) throw new Error('lost response');
      return '';
    }
    if (path.includes('/workflows/'))
      return JSON.stringify({
        workflow_runs: [++reads === 1 ? first : second],
      });
    if (path.endsWith('/jobs')) return JSON.stringify(snapshot);
    if (path.endsWith('/commits/main')) return options.current ?? head;
    throw new Error('unexpected API path');
  };
  return {
    writes,
    execute: () => retryPromotion({ gh, repo: 'o/r', nowMs, head }),
  };
}

test('only retries the exact admission failure and never repeats an ambiguous write', () => {
  const ok = replay();
  ok.execute();
  expect(ok.writes).toEqual(['repos/o/r/actions/jobs/24/rerun']);
  const lost = replay({ fail: true });
  expect(lost.execute).toThrow('lost response');
  expect(lost.writes).toEqual(ok.writes);
});

test('refuses stale, superseded, manual, foreign and repeated attempts', () => {
  for (const change of [
    { run_attempt: 2 },
    { event: 'workflow_dispatch' },
    { head_sha: 'b'.repeat(40) },
    { head_branch: 'topic' },
    { path: 'other' },
    { head_repository: { full_name: 'foreign/r' } },
    { created_at: 'invalid' },
    { created_at: '2026-12-21T08:00:00Z' },
    { conclusion: 'success' },
    { status: 'queued' },
  ]) {
    const trial = replay({ latest: { ...run, ...change } });
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
  for (const trial of [
    replay({ current: 'b'.repeat(40) }),
    replay({ recheck: { ...run, id: 18 } }),
    replay({ recheck: { ...run, run_attempt: 2 } }),
  ]) {
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
});

test('never repeats exposure or accepts incomplete prerequisite or recovery evidence', () => {
  for (const change of [
    { steps: [{ name: traffic, conclusion: 'failure' }] },
    {
      steps: [
        { name: admission, conclusion: 'failure' },
        { name: traffic, conclusion: 'success' },
      ],
    },
    { steps: [] },
    { run_id: 99 },
    { head_sha: 'b'.repeat(40) },
    { id: -1 },
  ]) {
    const trial = replay({
      evidence: {
        total_count: 5,
        jobs: jobs.map((job, i) => (i === 4 ? { ...job, ...change } : job)),
      },
    });
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
  for (const evidence of [
    { total_count: 6, jobs },
    { total_count: 4, jobs: jobs.slice(1) },
    {
      total_count: 5,
      jobs: jobs.map((j) =>
        j.name === 'Recover production' ? { ...j, conclusion: 'failure' } : j
      ),
    },
  ]) {
    const trial = replay({ evidence });
    trial.execute();
    expect(trial.writes).toEqual([]);
  }
});

test('a late deadline failure needs affirmative evidence that traffic was never touched', () => {
  for (const conclusion of ['skipped', 'success']) {
    const steps = [
      { name: traffic, conclusion: 'failure' },
      {
        name: 'Confirm promotion stopped before traffic for insufficient time',
        conclusion,
      },
    ];
    const trial = replay({
      evidence: {
        total_count: jobs.length,
        jobs: jobs.map((job) =>
          job.name === 'Promote release' ? { ...job, steps } : job
        ),
      },
    });
    trial.execute();
    expect(trial.writes).toHaveLength(conclusion === 'success' ? 1 : 0);
  }
});

test('only pre-traffic deadline failures signal a promotion retry', () => {
  const workflow = readYamlFixture(
    join(import.meta.dirname, '../../../../.github/workflows/deploy.yml')
  );
  const steps = listItems(
    valueAt(workflow, 'jobs', 'release-promote', 'steps'),
    'promotion'
  );
  const promote = steps.find((step) => fieldOf(step, 'id') === 'promote');
  const command = fieldOf(promote, 'run');
  const minimum = fieldOf(fieldOf(promote, 'env'), 'PROMOTION_WINDOW_SECONDS');
  if (typeof command !== 'string' || typeof minimum !== 'string')
    throw new Error('Missing promotion guard');
  const dir = mkdtempSync(join(tmpdir(), 'promotion-admission-'));
  try {
    const output = join(dir, 'output');
    for (const remaining of [29, 179, 180, 181]) {
      writeFileSync(output, '');
      const result = spawnSync(
        'bash',
        [
          '-ec',
          `date() { echo 1000; }
timeout() { echo invoked; return 17; }
${command}`,
        ],
        {
          encoding: 'utf8',
          env: {
            GITHUB_OUTPUT: output,
            RELEASE_DEADLINE: String(1000 + remaining),
            RELEASE_MINIMUM_BEFORE_PRODUCTION: '30',
            PROMOTION_WINDOW_SECONDS: minimum,
          },
        }
      );
      const admitted = remaining >= 180;
      expect(result.status).toBe(admitted ? 17 : 1);
      expect(result.stdout.includes('invoked')).toBe(admitted);
      expect(readFileSync(output, 'utf8')).toBe(
        admitted ? '' : 'window_expired=true\n'
      );
    }
  } finally {
    removeTree(dir);
  }
});

// regression: promotion-window-raced-the-workflow-clock
test('a promotion admitted late in the run still gets its whole safety window', () => {
  const workflow = readYamlFixture(
    join(import.meta.dirname, '../../../../.github/workflows/deploy.yml')
  );
  const job = valueAt(workflow, 'jobs', 'release-promote');
  const steps = listItems(fieldOf(job, 'steps'), 'promotion');
  const admission = fieldOf(steps[0], 'run');
  const promote = steps.find((step) => fieldOf(step, 'id') === 'promote');
  const window = Number(
    fieldOf(fieldOf(promote, 'env'), 'PROMOTION_WINDOW_SECONDS')
  );
  const timeout = Number(fieldOf(job, 'timeout-minutes')) * 60;
  if (typeof admission !== 'string') throw new Error('Missing admission');
  const dir = mkdtempSync(join(tmpdir(), 'promotion-clock-'));
  try {
    const remainingFor = (name: string) => {
      const env = join(dir, name);
      writeFileSync(env, '');
      const { status } = spawnSync(
        'bash',
        [
          '-c',
          `date() { if [[ "$1" == -d ]]; then echo 1000; else echo 1155; fi; }
timeout() { echo 2026-01-01T00:00:00Z; }
${admission}`,
        ],
        {
          env: {
            PATH: process.env['PATH'],
            GITHUB_JOB: name,
            GITHUB_ENV: env,
            GITHUB_STEP_SUMMARY: join(dir, 'summary'),
            GITHUB_REPOSITORY: 'o/r',
            GITHUB_RUN_ID: '1',
            GITHUB_RUN_ATTEMPT: '1',
            STAGE_SECONDS: '290',
            RELEASE_MINIMUM_BEFORE_SETUP: '45',
          },
        }
      );
      expect(status).toBe(0);
      return Number(readFileSync(env, 'utf8').trim().split('=')[1]) - 1155;
    };
    const remaining = remainingFor('release-promote');
    expect(remaining).toBeGreaterThanOrEqual(window + 45);
    expect(remaining).toBeLessThan(timeout);
    expect(remainingFor('release-data')).toBe(135);
  } finally {
    removeTree(dir);
  }
});

test('explicit recovery checks the release first and keeps routine duties on error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'promotion-wake-'));
  try {
    const log = join(dir, 'calls');
    writeFileSync(
      join(dir, 'gh'),
      `#!/bin/sh
echo "$*" >> "$CALLS"
case "$*" in
  *deploy.yml/runs*) exit 1;;
  *health.yml/runs*) date -u +%FT%TZ;;
  *exploratory-testing.yml/runs*) date -u +%FT%TZ;;
esac
`,
      { mode: 0o755 }
    );
    const result = spawnSync(
      'bun',
      [join(import.meta.dirname, 'ci-watchdog-cli.ts')],
      {
        encoding: 'utf8',
        env: {
          PATH: `${dir}:${process.env['PATH']}`,
          GITHUB_REPOSITORY: 'o/r',
          GITHUB_SHA: head,
          GITHUB_REF: 'refs/heads/main',
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          RECOVER_PROMOTION: 'true',
          CALLS: log,
        },
      }
    );
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    expect(calls[0]).toContain('deploy.yml/runs');
    expect(
      calls.filter((line) => line.includes('deploy.yml/runs'))
    ).toHaveLength(1);
    expect(calls.join('\n')).toContain('status=queued');
    expect(calls.join('\n')).toContain('health.yml/runs');
    expect(calls.at(-1)).toContain('exploratory-testing.yml/runs');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      'Promotion recovery could not be confirmed'
    );
    expect(result.stdout).toContain('Health last ran');
  } finally {
    removeTree(dir);
  }
});

test.each([0, 1])(
  'a promotion request with exit %i cannot cancel itself during queue propagation',
  (code) => {
    const dir = mkdtempSync(join(tmpdir(), 'promotion-propagation-'));
    try {
      const log = join(dir, 'calls');
      const createdAt = new Date(nowMs - 600_000).toISOString();
      const clock = join(dir, 'clock.ts');
      writeFileSync(clock, `Date.now = () => ${nowMs};`);
      const queued = {
        id: run.id,
        path: run.path,
        event: 'push',
        headBranch: 'main',
        displayTitle: 'Release · push',
        status: 'queued',
        createdAt,
        url: 'https://example.com/run',
      };
      writeFileSync(
        join(dir, 'gh'),
        `#!/bin/sh
echo "$*" >> "$CALLS"
case "$*" in
  *deploy.yml/runs*) echo '${JSON.stringify({ workflow_runs: [{ ...run, created_at: createdAt }] })}';;
  */attempts/1/jobs*) echo '${JSON.stringify({ total_count: jobs.length, jobs })}';;
  */commits/main*) echo "$GITHUB_SHA";;
  */jobs/24/rerun*) exit ${code};;
  *status=queued*) echo '${JSON.stringify(queued)}'; echo '${JSON.stringify({ ...queued, id: 18 })}';;
  *health.yml/runs*) date -u +%FT%TZ;;
  *exploratory-testing.yml/runs*) date -u +%FT%TZ;;
esac
`,
        { mode: 0o755 }
      );
      spawnSync(
        'bun',
        ['--preload', clock, join(import.meta.dirname, 'ci-watchdog-cli.ts')],
        {
          env: {
            PATH: `${dir}:${process.env['PATH']}`,
            GITHUB_REPOSITORY: 'o/r',
            GITHUB_SHA: head,
            GITHUB_REF: 'refs/heads/main',
            GITHUB_EVENT_NAME: 'workflow_dispatch',
            RECOVER_PROMOTION: 'true',
            CALLS: log,
          },
        }
      );
      const calls = readFileSync(log, 'utf8');
      expect(calls.match(/jobs\/24\/rerun/g)).toHaveLength(1);
      expect(calls).not.toContain('runs/17/force-cancel');
      expect(calls).toContain('runs/18/force-cancel');
    } finally {
      removeTree(dir);
    }
  }
);
