import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reconcile } from './failure-reconciliation-report';
import { currentIssueKey } from './failure-workflow-history';
import { randomizedEvidence } from './randomized-evidence';
import type { Run } from './workflow-evidence';

const run: Run = {
  id: 10,
  path: '.github/workflows/verify-randomized-tests.yml',
  head_sha: 'a'.repeat(40),
  html_url: 'https://github.com/example/repo/actions/runs/10',
  event: 'schedule',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:01:00Z',
  conclusion: 'failure',
  run_attempt: 2,
};
const file = 'product/game/game-shared/tests/a.test.ts';
const other = 'platform/build/demo/tests/b.test.ts';
function evidence(r: Run, suite: string, result: unknown, shard = 1) {
  const job = {
    name: 'verify-nightly:random (' + shard + '/4)',
    conclusion: r.conclusion,
    steps: [
      { name: 'verify-nightly:random', conclusion: r.conclusion },
      { name: 'Retain randomized evidence', conclusion: 'success' },
    ],
  };
  return randomizedEvidence(r, [job], (_, name, dir) => {
    expect(name).toBe(
      ['verify-nightly-random', r.id, r.run_attempt, shard].join('-')
    );
    const root = shard === 1 ? dir : join(dir, 'apps/stack/.cache/randomized');
    mkdirSync(root, { recursive: true });
    writeFileSync(
      join(root, suite + '.json'),
      JSON.stringify({ shard: shard + '/4', result, logs: 'private' })
    );
  });
}
test('each randomized failure persists across shards and runs until the exact replay passes', () => {
  const failed = {
    seed: -42,
    failedFiles: [
      file,
      other,
      '/home/private.test.ts',
      'product/../private.test.ts',
      'product/test/ghp_private.test.ts',
    ],
    replayFiles: [],
  };
  const changes = reconcile(
    run,
    evidence(run, 'pbt-random', failed),
    new Map()
  );
  expect(changes).toHaveLength(2);
  const known = new Map(
    changes.map(({ key, body }, i) => {
      expect(currentIssueKey(key)).toBe(key);
      expect(body).not.toContain('private');
      expect(body).toContain('replay_seed -42');
      return [key, { number: i + 1, body }] as const;
    })
  );
  const next = { ...run, id: 11, event: 'workflow_dispatch' };
  expect(
    reconcile(next, evidence(next, 'pbt-random', failed, 2), known).map(
      (c) => c.number
    )
  ).toEqual([1, 2]);
  const green = { ...next, conclusion: 'success', head_sha: 'b'.repeat(40) };
  const replay = { seed: -42, failedFiles: [], replayFiles: [file] };
  for (const jobs of [
    evidence(green, 'fuzz', replay),
    evidence(green, 'pbt-random', { ...replay, seed: 0 }),
    evidence(green, 'pbt-random', undefined),
    evidence(green, 'pbt-random', { ...replay, replayFiles: [] }),
    evidence({ ...green, event: 'schedule' }, 'pbt-random', replay),
  ])
    expect(reconcile(green, jobs, known)).toEqual([]);
  expect(
    reconcile(green, evidence(green, 'pbt-random', replay, 3), known)
  ).toMatchObject([{ state: 'closed', number: 1 }]);
});
test('fuzz failures keep seed zero and missing evidence keeps the shard failure', () => {
  const failed = { seed: 0, failedFiles: [file], replayFiles: [] };
  expect(evidence(run, 'fuzz', failed)).toEqual([
    { name: 'fuzz replay_seed 0 ' + file, conclusion: 'failure' },
  ]);
  expect(evidence(run, 'fuzz', { ...failed, seed: 2 ** 31 })[0]?.name).toBe(
    'verify-nightly:random (1/4)'
  );
});

test('unavailable artifacts preserve failures and never certify a replay', () => {
  const missing = () => {
    throw new Error('artifact expired');
  };
  const shard = {
    name: 'verify-nightly:random (1/4)',
    conclusion: 'failure',
    steps: [
      { name: 'verify-nightly:random', conclusion: 'failure' },
      { name: 'Retain randomized evidence', conclusion: 'success' },
    ],
  };
  const otherJob = { name: 'setup', conclusion: 'failure' };
  expect(randomizedEvidence(run, [shard, otherJob], missing)).toEqual([
    shard,
    otherJob,
  ]);
  const replay = { ...run, event: 'workflow_dispatch', conclusion: 'success' };
  const green = {
    ...shard,
    conclusion: 'success',
    steps: shard.steps.map((step) => ({ ...step, conclusion: 'success' })),
  };
  expect(randomizedEvidence(replay, [green], missing)).toEqual([]);
});
