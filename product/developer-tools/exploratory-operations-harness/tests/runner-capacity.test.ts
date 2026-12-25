import { expect, test } from 'bun:test';
import { capacityFor } from '../src/runner-capacity';
import { workflowRun } from './fake-github';

const NOW = Date.parse('2026-12-22T12:00:00Z');

function run(file: string, status: string, minutesAgo: number) {
  return workflowRun({
    path: `.github/workflows/${file}`,
    status,
    conclusion: null,
    created_at: new Date(NOW - minutesAgo * 60_000).toISOString(),
  });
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
  ['abandoned long ago', run('verify-pr.yml', 'queued', 60 * 24 * 30)],
  ['its own', run('exploratory-testing.yml', 'queued', 5)],
])('a run that is %s does not count as waiting', (_, queued) => {
  expect(capacityFor([queued, queued, queued], NOW, 6).shards).toBe(6);
});

test('a busy repository keeps half of the runners', () => {
  const active = Array.from({ length: 31 }, () =>
    run('verify-pr.yml', 'in_progress', 2)
  );
  expect(capacityFor(active, NOW, 6).shards).toBe(3);
});
