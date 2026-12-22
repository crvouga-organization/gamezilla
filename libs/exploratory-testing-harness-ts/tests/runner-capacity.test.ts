import { expect, test } from 'bun:test';
import { emphasisFor } from '../src/changed-emphasis';
import type { ObservedRun } from '../src/runner-capacity';
import { capacityFor, readRuns } from '../src/runner-capacity';

const NOW = Date.parse('2026-12-22T12:00:00Z');

function run(path: string, status: string, minutesAgo: number): ObservedRun {
  return {
    path: `.github/workflows/${path}`,
    status,
    created_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
  };
}

test('an idle repository gets every runner', () => {
  expect(capacityFor([], NOW, 6).shards).toBe(6);
  expect(capacityFor([run('release.yml', 'completed', 3)], NOW, 6).shards).toBe(
    6
  );
});

test('exploration steps aside for work that waits', () => {
  const waiting = [2, 3, 4].map((ago) => run('verify-pr.yml', 'queued', ago));
  expect(capacityFor(waiting.slice(0, 1), NOW, 6).shards).toBe(1);
  expect(capacityFor(waiting, NOW, 6)).toMatchObject({ shards: 0 });
});

test.each([
  ['just queued', run('verify-pr.yml', 'queued', 0.5)],
  ['abandoned weeks ago', run('verify-pr.yml', 'queued', 50_000)],
  ['exploration itself', run('exploratory-testing.yml', 'queued', 5)],
])('a run that is %s does not count as waiting', (_name, waiting) => {
  expect(capacityFor([waiting, waiting, waiting], NOW, 6).shards).toBe(6);
});

test('a busy repository leaves room', () => {
  const active = Array.from({ length: 31 }, () =>
    run('verify-pr.yml', 'in_progress', 2)
  );
  expect(capacityFor(active, NOW, 6).shards).toBe(3);
});

test('runs are read from the reply of the GitHub API', () => {
  const reply = [{ ...run('a.yml', 'queued', 1), id: 5, name: 'A' }];
  expect(readRuns(reply)).toEqual([run('a.yml', 'queued', 1)]);
});

test('targets whose packages changed are explored more', () => {
  const targets = [
    { id: 'one', sources: ['libs/pong-shared-ts'] },
    { id: 'two', sources: ['pkgs/sync-engine-shared-ts'] },
  ];
  expect(
    emphasisFor(targets, ['libs/pong-shared-ts/src/rules.ts', 'README.md'])
  ).toEqual({ one: 3 });
});
