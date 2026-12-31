import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  durationReport,
  historyWindow,
  mergeThroughput,
  WORKFLOW_DURATION_SECONDS,
  type WorkflowRun,
} from './ci-duration';

function run(
  conclusion: string | null,
  seconds: number,
  status = 'completed',
  startSeconds = 0
): WorkflowRun {
  const stamp = (value: number) =>
    new Date(Date.UTC(2026, 10, 30, 0, 0, value)).toISOString();
  return {
    event: 'push',
    head_branch: 'main',
    display_title: 'Release · push',
    conclusion,
    status,
    created_at: stamp(startSeconds),
    updated_at: stamp(startSeconds + seconds),
    html_url: 'https://example.test/run',
  };
}

test('the merge objective counts distinct healthy squashes and includes idle hours', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const green = (id: number, age: number) => ({
    ...run('success', 45, 'completed', (24 - age) * 3600),
    head_sha: String(id).padStart(40, '0'),
    head_commit: { message: `Work (#${id})\n\nBody` },
    run_attempt: 1,
  });
  const first = green(1, 0.5);
  const report = mergeThroughput(
    [
      first,
      green(2, 1.5),
      green(3, 2.5),
      green(4, 2.5),
      green(5, 24),
      green(6, -1),
      first,
      { ...green(7, 1.5), head_sha: first.head_sha },
      { ...green(1, 1.5), head_sha: 'different' },
      { ...green(8, 3.5), event: 'workflow_dispatch' },
      { ...green(9, 3.5), conclusion: 'failure' },
      { ...green(10, 3.5), run_attempt: 2 },
      { ...green(11, 3.5), head_branch: 'feature' },
      {
        ...green(12, 3.5),
        head_commit: { message: 'Direct push\n\nRefs (#12)' },
      },
    ],
    now
  );
  expect(report).toContain('0.17 over 24h (4 PRs)');
  expect(report).toContain('three consecutive hours 1, target 21');
  expect(mergeThroughput([], now)).toContain('0.00 over 24h (0 PRs)');
});

// regression: cd-duration-omits-failures
test('duration reports count failures, cancellations and incomplete runs beside successful p95', () => {
  const { lines } = durationReport(
    'Release',
    [
      run('success', 10),
      run('success', 20),
      run('failure', 1),
      run('cancelled', 2),
      run('skipped', 3),
      run(null, 0, 'queued'),
    ],
    new Date(Date.UTC(2026, 10, 30, 0, 0, 30))
  );
  const output = lines.join('\n');
  expect(output).toContain('successful p95: 20s (n=2)');
  expect(output).toContain(
    '2 successful, 1 failed, 1 cancelled, 1 skipped, 1 incomplete'
  );
});

test('duration ceilings come from the budget file and a high p95 warns before a breach', () => {
  expect(WORKFLOW_DURATION_SECONDS['Release']).toEqual([
    'deploy.yml',
    180,
    300,
  ]);
  const { lines, missed } = durationReport(
    'Release',
    [run('success', 260), run('success', 290)],
    new Date(Date.UTC(2026, 10, 30, 0, 3, 0))
  );
  const output = lines.join('\n');
  expect(missed).toBe(0);
  expect(output).toContain('successful max: 290s (n=2)');
  expect(output).toContain(
    '::warning::Release p95 290s is above 80% of its 300s ceiling'
  );
});

test('a run over its ceiling is listed and fails the report', () => {
  const { lines, missed } = durationReport(
    'Release',
    [run('success', 310)],
    new Date(Date.UTC(2026, 10, 30, 0, 3, 0))
  );
  expect(missed).toBe(1);
  expect(lines.at(-1)).toBe('https://example.test/run (310s, success)');
});

test('a rerun is timed from its own attempt, not from the run creation', () => {
  const rerun: WorkflowRun = {
    ...run('success', 100, 'completed', 0),
    run_started_at: new Date(Date.UTC(2026, 10, 30, 0, 10, 0)).toISOString(),
    updated_at: new Date(Date.UTC(2026, 10, 30, 0, 11, 40)).toISOString(),
  };
  const { lines, missed } = durationReport(
    'Release',
    [rerun],
    new Date(Date.UTC(2026, 10, 30, 0, 12, 0))
  );
  expect(missed).toBe(0);
  expect(lines.join('\n')).toContain('successful max: 100s (n=1)');
});

const now = new Date('2026-11-30T01:00:00Z');

test('a green rerun cannot erase a reliability miss and a first attempt includes its queue', () => {
  const queued = {
    ...run('success', 90),
    run_attempt: 1,
    run_started_at: '2026-11-30T00:01:00Z',
  };
  const report = durationReport(
    'Release',
    [queued, { ...queued, run_attempt: 2 }],
    now
  );
  expect(report.lines.join('\n')).toContain('successful p95: 90s');
  expect(report.lines.join('\n')).toContain('50.00% (1/2');
  expect(report.violations).toContain(
    'Release first-attempt success rate below 99%'
  );
});

test('Release counts cancelled promotions and excludes rollbacks', () => {
  const release = {
    ...run('success', 180),
    head_branch: 'main',
    event: 'push',
    display_title: 'Release · push',
  };
  const report = durationReport(
    'Release',
    [
      release,
      { ...release, conclusion: 'cancelled' },
      { ...release, display_title: 'Release · rollback' },
    ],
    now
  );
  expect(report.violations).toEqual([
    'Release first-attempt success rate below 99%',
  ]);
  expect(report.lines.join('\n')).toContain('50.00% (1/2');
});

test('a diagnostic cannot substitute for the scheduled Nightly and all-red history fails', () => {
  const nightly = {
    ...run('failure', 100),
    event: 'schedule',
    display_title: 'Verify Nightly · schedule',
  };
  const diagnostic = {
    ...nightly,
    event: 'workflow_dispatch',
    display_title: 'Verify Nightly · diagnostic gate',
    conclusion: 'success',
  };
  expect(
    durationReport('Verify Nightly', [diagnostic], now).violations
  ).toEqual(['No completed scheduled Nightly in 48 hours']);
  expect(
    durationReport('Verify Nightly', [nightly, diagnostic], now).violations
  ).toEqual(['Verify Nightly first-attempt success rate below 99%']);
});

test.each([
  ['Release', 144, 'push', 'Release · push'],
  ['Verify Nightly', 1440, 'schedule', 'Verify Nightly · schedule'],
] as const)(
  '%s warns as soon as less than one fifth of the budget remains',
  (stage, goal, event, title) => {
    const report = (seconds: number) =>
      durationReport(
        stage,
        [
          {
            ...run('success', seconds),
            event,
            head_branch: 'main',
            display_title: title,
          },
        ],
        now
      );
    const warning = '::warning::' + stage + ' p95 headroom goal ≤' + goal + 's';
    expect(report(goal).lines.join('\n')).not.toContain(warning);
    expect(report(goal + 1).lines.join('\n')).toContain(warning);
    expect(report(goal + 1).violations).toEqual([]);
  }
);

test('a daily stage reads one day of runs and Nightly reads a week', () => {
  const now = new Date('2026-12-12T12:30:00.999Z');
  expect(historyWindow('deploy.yml', now)).toBe(
    '2026-12-11T12:30:00Z..2026-12-12T12:30:00Z'
  );
  expect(historyWindow('verify-nightly.yml', now)).toBe(
    '2026-12-05T12:30:00Z..2026-12-12T12:30:00Z'
  );
});

// regression: health-timed-the-removed-pull-request-checks
test('every timed stage still has its workflow', () => {
  const workflows = join(import.meta.dirname, '../../../../.github/workflows');
  const files = Object.values(WORKFLOW_DURATION_SECONDS).map(([file]) => file);
  expect(files).toEqual(['health.yml', 'deploy.yml', 'verify-nightly.yml']);
  for (const file of files)
    expect(existsSync(join(workflows, file))).toBe(true);
});
