import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { balanceShards, type VerifyTask } from './verify-shards';
import { publishedTasks } from './verify-stage-cache';

function task(
  taskId: string,
  dependencies: string[] = [],
  cacheable = true
): VerifyTask {
  return {
    taskId,
    dependencies,
    cacheable,
    hash: taskId,
    hit: false,
    source: null,
    command: 'bun test',
    directory: 'product/developer-tools/storybook-harness',
    seconds: 1,
    durationSource: 'fallback',
  };
}

test('uncacheable Storybook coverage stays with its checks instead of publishing a nonexistent archive', () => {
  // regression: uncacheable-storybook-prerequisite-transfer
  const build = task('@product/storybook-harness#storybook:build');
  const coverage = task(
    '@product/storybook-harness#storybook:coverage',
    [build.taskId],
    false
  );
  const checks = [
    task('@product/storybook-harness#test', [coverage.taskId]),
    task('@product/storybook-harness#ci:storybook', [
      build.taskId,
      coverage.taskId,
    ]),
  ];
  const plan = balanceShards([build, coverage, ...checks], 4);
  const owner = present(
    plan.shards.find((shard) => shard.tasks.includes(coverage)),
    'plan.shards.find((shard) => shard.tasks.includes(coverage))'
  );
  expect(owner.stage).toBe('verifications');
  expect(owner.tasks).toEqual(expect.arrayContaining([coverage, ...checks]));
  for (const shard of plan.shards)
    expect(
      publishedTasks(plan, shard).every((entry) => entry.cacheable !== false)
    ).toBe(true);
  expect(plan.tasks).toHaveLength(4);
});

function expectChainSharesOwner(
  plan: ReturnType<typeof balanceShards>,
  tasks: readonly VerifyTask[],
  chain: readonly VerifyTask[]
): void {
  const owners = new Map(
    plan.shards.flatMap((shard) =>
      shard.tasks.map((entry) => [entry.taskId, shard.index])
    )
  );
  for (const entry of tasks)
    for (const dependency of entry.dependencies)
      if (chain.some((candidate) => candidate.taskId === dependency))
        expect(owners.get(entry.taskId)).toBe(owners.get(dependency));
}

test('every uncacheable dependency executes with its consumers in any discovery order', () => {
  assertProperty(
    'uncacheable verification ownership',
    fc.property(
      fc.integer({ min: 1, max: 6 }),
      fc.integer({ min: 1, max: 6 }),
      fc.boolean(),
      (depth, width, fanIn) => {
        const build = task('portable#build');
        const chain: VerifyTask[] = [];
        for (let index = 0; index < depth; index++)
          chain.push(
            task(
              `live-${index}`,
              [chain.at(-1)?.taskId ?? build.taskId],
              index > 0 && index % 2 === 1
            )
          );
        const leaf = present(chain.at(-1), 'chain.at(-1)');
        const independent = task('other-check');
        const checks = Array.from({ length: width }, (_, index) =>
          task(`check-${index}`, [
            leaf.taskId,
            ...(fanIn ? [independent.taskId] : []),
          ])
        );
        const tasks = [build, ...chain, independent, ...checks];
        for (const ordered of [tasks, [...tasks].reverse()]) {
          const plan = balanceShards(ordered, 4);
          expectChainSharesOwner(plan, tasks, chain);
          expect(plan.shards.flatMap((shard) => shard.tasks)).toHaveLength(
            tasks.length
          );
        }
      }
    )
  );
});
