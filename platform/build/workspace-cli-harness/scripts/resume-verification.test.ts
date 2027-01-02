import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eligible, overdue, pending } from './resume-verification';

const root = join(import.meta.dirname, '../../../..');

const file = 'verify-lint.yml';
const source = 'on:\n  push:\n    branches: [main]\n  workflow_dispatch:\n';

test('only unconditional main verification with a plain manual trigger is resumable', () => {
  expect(eligible(file, source)).toBe(true);
  for (const name of [
    'deploy-web.yml',
    'ops-resume-verification.yml',
    'verify-../deploy.yml',
  ])
    expect(eligible(name, source)).toBe(false);
  for (const other of [
    source.replace('main', 'develop'),
    source.replace('branches:', 'paths: [src/**]\n    branches:'),
    source.replace('workflow_dispatch:', 'schedule:'),
    source + '    inputs: {}',
    source + '  pull_request:',
  ])
    expect(eligible(file, other)).toBe(false);
});

function page(...results: (string | null)[]) {
  return {
    total_count: results.length,
    workflow_runs: results.map((conclusion) => ({
      path: '.github/workflows/' + file,
      run_attempt: 1,
      conclusion,
    })),
  };
}

test('missing or interrupted pushes get one dispatch per workflow and SHA', () => {
  for (const pushes of [
    page(),
    page('cancelled'),
    page('timed_out'),
    page('skipped'),
  ]) {
    expect(pending([file], pushes, page())).toEqual([file]);
    expect(pending([file], pushes, page('cancelled'))).toEqual([]);
  }
  for (const result of [null, 'success', 'failure', 'action_required']) {
    expect(pending([file], page(result, 'cancelled'), page())).toEqual([]);
    expect(pending([file], page(), page(result))).toEqual([]);
  }
  const retried = page('cancelled');
  for (const run of retried.workflow_runs) run.run_attempt = 2;
  expect(pending([file], retried, page())).toEqual([]);
});

test('bound writes independently of other runs and reject truncated history', () => {
  const files = Array.from({ length: 6 }, (_, i) => 'verify-' + i + '.yml');
  expect(pending(files, page('failure'), page('success'))).toEqual(
    files.slice(0, 4)
  );
  const truncated = { ...page(), total_count: 101 };
  expect(() => pending(files, truncated, page())).toThrow('Incomplete');
  expect(() => pending(files, page(), truncated)).toThrow('Incomplete');
});

test('missed verification schedules resume only when an equivalent check is idle and overdue', () => {
  const yaml =
    'on:\n  schedule:\n    - cron: "0 * * * *"\n  workflow_dispatch:\n';
  const now = Date.parse('2027-01-01T03:46:00Z');
  const last = { created_at: '2027-01-01T02:10:00Z', conclusion: 'success' };
  const file = 'verify-health.yml';
  expect(overdue(file, yaml, { created_at: last.created_at }, now)).toBeTrue();
  expect(
    overdue(file, yaml, { created_at: last.created_at }, now - 120000)
  ).toBeFalse();
  expect(overdue(file, yaml, last, now)).toBeTrue();
  expect(overdue(file, yaml, last, now - 120000)).toBeFalse();
  expect(overdue(file, yaml, { ...last, conclusion: null }, now)).toBeFalse();
  expect(overdue(file, yaml + '    inputs: {}', last, now)).toBeFalse();
  for (const other of [
    'deploy-web.yml',
    'ops-billing-sync.yml',
    'verify-live-journey-diagnostics.yml',
    'verify-restore-drill.yml',
    'verify-availability.yml',
  ])
    expect(overdue(other, yaml, last, now)).toBeFalse();
});

test('production live journeys stay resumable while manual diagnostics stay excluded', () => {
  const liveFile = 'verify-live-journeys.yml';
  const liveSource = readFileSync(
    join(root, '.github/workflows', liveFile),
    'utf8'
  );
  const last = { created_at: '2027-01-01T02:00:00Z', conclusion: 'failure' };
  expect(
    overdue(liveFile, liveSource, last, Date.parse('2027-01-01T03:00:00Z'))
  ).toBeTrue();
  expect(
    overdue(liveFile, liveSource, last, Date.parse('2027-01-01T02:30:00Z'))
  ).toBeFalse();
  expect(
    overdue(
      liveFile,
      liveSource,
      { ...last, conclusion: null },
      Date.parse('2027-01-01T05:00:00Z')
    )
  ).toBeFalse();
  const diagFile = 'verify-live-journey-diagnostics.yml';
  const diagSource = readFileSync(
    join(root, '.github/workflows', diagFile),
    'utf8'
  );
  expect(
    overdue(diagFile, diagSource, last, Date.parse('2027-01-01T05:00:00Z'))
  ).toBeFalse();
});
