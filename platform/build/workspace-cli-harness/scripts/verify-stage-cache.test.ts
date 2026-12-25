import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { collectResults } from './verify-shard-results';
import type { VerifyPlan, VerifyTask } from './verify-shards';
import { prepareStage } from './verify-stage-cache';

function task(
  id: string,
  dependencies: string[] = [],
  hit = false
): VerifyTask {
  return {
    taskId: id,
    hash: id.replaceAll(/\W/g, ''),
    hit,
    source: hit ? 'LOCAL' : null,
    dependencies,
    command: 'bun test',
    directory: 'platform/build/workspace-cli-harness',
    seconds: 1,
    durationSource: 'fallback',
  };
}

function blockedPlan(): {
  readonly plan: VerifyPlan;
  readonly shard: VerifyPlan['shards'][number];
  readonly dependent: VerifyTask;
  readonly independent: VerifyTask;
  readonly cached: VerifyTask;
} {
  const prerequisite = task('@product/chess-root-harness#prepare:spec');
  const dependent = task('@product/chess-root-harness#test:spec:0', [
    prerequisite.taskId,
  ]);
  const independent = task('@platform/workspace-cli-harness#test');
  const cached = task(
    '@platform/workspace-cli-harness#verify:actionlint',
    [],
    true
  );
  const shard = {
    index: 0,
    stage: 'verifications' as const,
    seconds: 3,
    tasks: [dependent, independent, cached],
  };
  const plan: VerifyPlan = {
    version: 2,
    tasks: [prerequisite, ...shard.tasks],
    shards: [
      shard,
      {
        index: 1,
        stage: 'prerequisites',
        seconds: 1,
        tasks: [prerequisite],
      },
    ],
  };
  return { plan, shard, dependent, independent, cached };
}

test('a missing recovery draw preserves independent verifications and their cached verdicts', async () => {
  // regression: missing-prerequisite-hides-independent-checks
  const root = mkdtempSync(join(tmpdir(), 'verify-stage-blocked-'));
  try {
    const { plan, shard, dependent, independent, cached } = blockedPlan();
    const stage = await prepareStage(
      plan,
      shard,
      {
        TURBO_CACHE_DIR: join(root, '.turbo/cache'),
      },
      root
    );
    expect([...stage.blocked]).toEqual([dependent.taskId]);
    const result = collectResults({
      plan,
      shard,
      needed: new Set(),
      status: 1,
      env: {},
      summary: {
        tasks: [
          {
            taskId: independent.taskId,
            hash: independent.hash,
            cache: { status: 'MISS' },
            execution: { exitCode: 0, startTime: 0, endTime: 1 },
          },
        ],
      },
    });
    expect(result.verdict).toBe(1);
    expect(
      result.results.map(({ taskId, passed }) => ({ taskId, passed }))
    ).toEqual([
      { taskId: cached.taskId, passed: true },
      { taskId: independent.taskId, passed: true },
      { taskId: dependent.taskId, passed: false },
    ]);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
