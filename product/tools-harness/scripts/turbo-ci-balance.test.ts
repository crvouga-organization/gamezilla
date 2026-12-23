import { expect, test } from 'bun:test';
import { partitionPrTasks } from './turbo-ci-plan';

test('the product type check and slow suites get separate runners before lighter harness tests', () => {
  const heavy = [
    '@apps/product#tc',
    '@product/profile-harness#test',
    '@product/friends-harness#test',
    '@product/hearts-harness#test',
    '@product/tools-harness#test',
  ];
  const tasks = [
    ...heavy,
    '@product/account-privacy-harness#test',
    '@product/billing-harness#test',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/x',
    dependencies: [],
  }));
  const shards = heavy.map((_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: heavy.length }, {})
  );
  for (const shard of shards)
    expect(shard.filter((task) => heavy.includes(task.taskId))).toHaveLength(1);
  expect(shards.flat()).toHaveLength(tasks.length);
});

test('a workspace lint cache miss spreads expensive checks and the remaining lint work', () => {
  const expensive = [
    '@apps/product#lint',
    '@product/game-session-shared#lint',
    '@product/game-session-client#lint',
    '@product/game-matchmaking-client#lint',
    '@product/game-puzzle-client#lint',
  ];
  const tasks = [
    ...expensive,
    ...Array.from(
      { length: 13 },
      (_, i) => '@product/ui-' + String(i) + '-client#lint'
    ),
    '@product/chess-harness#test',
    '@apps/product#tc',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/x',
    dependencies: [],
  }));
  const shards = expensive.map((_, i) =>
    partitionPrTasks(
      tasks,
      { index: i + 1, total: expensive.length },
      {
        '@apps/product#lint': 50,
        '@product/game-session-shared#lint': 6,
      }
    )
  );
  for (const shard of shards) {
    expect(
      shard.filter((task) => expensive.includes(task.taskId))
    ).toHaveLength(1);
    const lintCount = shard.filter((task) =>
      task.taskId.endsWith('#lint')
    ).length;
    expect([3, 4]).toContain(lintCount);
  }
  expect(
    shards
      .flat()
      .map((task) => task.taskId)
      .sort()
  ).toEqual(tasks.map((task) => task.taskId).sort());
});

test('the shared build is scheduled as one job before long suites take the remaining runners', () => {
  const build = '@apps/product#build';
  const tasks = [
    '@apps/product#verify:bundle-budget',
    '@apps/product#verify:worker-bundle',
    '@apps/product#verify:worker-retirement',
    '@product/chess-harness#test',
    '@product/profile-harness#test',
    '@product/hearts-harness#test',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/x',
    dependencies: taskId.includes('#verify:') ? [build] : [],
  }));
  const plan = (input: typeof tasks) =>
    [1, 2, 3, 4].map((index) =>
      partitionPrTasks(input, { index, total: 4 }, { [build]: 22 })
    );
  const shards = plan(tasks);
  expect(shards).toEqual(plan([...tasks].reverse()));
  expect(shards[1]).toEqual(tasks.slice(0, 3));
  expect(shards.map((shard) => shard.length)).toEqual([1, 3, 1, 1]);
});

test('a heavy two-shard PR leaves headroom on shard 1 for coverage and CI contracts', () => {
  const costs: Record<string, number> = {
    '@product/journey-scenarios-harness#test': 81,
    '@product/journey-scenarios-harness#test:unit:1': 74,
    '@product/journey-scenarios-harness#test:unit:2': 77,
    '@product/arcade-scenarios-harness#test': 64,
    '@product/game-scenarios-harness#test': 62,
    '@product/match-scenarios-harness#test': 42,
    '@product/turn-game-scenarios-harness#test': 44,
    '@product/puzzle-scenarios-harness#test:unit:1': 32,
    '@product/puzzle-scenarios-harness#test:unit:2': 44,
    '@product/synthetic-population-harness#test': 40,
    '@product/tools-harness#test': 45,
    '@apps/product#tc': 65,
    '@product/light-cycles-harness#tc': 45,
    '@product/arcade-scenarios-harness#tc': 40,
  };
  const tasks = Object.keys(costs).map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/x',
    dependencies: [],
  }));
  const [shard1, shard2] = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, costs)
  );
  const sum = (bucket: readonly { readonly taskId: string }[] | undefined) =>
    (bucket ?? []).reduce(
      (total, task) => total + (costs[task.taskId] ?? 0),
      0
    );
  expect(sum(shard1)).toBeLessThan(sum(shard2) - 200);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('slow harness lints and tools tests are priced accurately so shard 1 stays under preflight headroom', () => {
  const tasks = [
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/arcade-scenarios-harness#test',
    '@product/game-scenarios-harness#test',
    '@product/match-scenarios-harness#test',
    '@product/turn-game-scenarios-harness#test',
    '@product/tools-harness#test',
    '@product/games-harness#lint',
    '@product/light-cycles-harness#lint',
    '@product/game-scenarios-harness#lint',
    '@product/synthetic-population-harness#lint',
    '@apps/product#lint',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/x',
    dependencies: [],
  }));
  const [shard1, shard2] = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, {})
  );
  const s1Ids = new Set((shard1 ?? []).map((t) => t.taskId));
  expect(
    s1Ids.has('@product/games-harness#lint') &&
      s1Ids.has('@product/tools-harness#test')
  ).toBe(false);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('two-shard server PRs offload scenario and runtime suites to shard 1 when recorded costs are stale or missing', () => {
  const build = '@apps/product#build';
  const staleCosts: Record<string, number> = {
    [build]: 22,
    '@product/journey-scenarios-harness#test': 81,
    '@product/journey-scenarios-harness#test:unit:1': 74,
    '@product/journey-scenarios-harness#test:unit:2': 77,
    '@product/command-scenarios-harness#test': 65,
    '@product/runtime-server#test': 57,
    '@product/match-scenarios-harness#test': 42,
    '@product/tools-harness#test': 4,
    '@apps/product#tc': 38,
    '@apps/product#lint': 50,
    '@apps/product-api#lint': 25,
  };
  const tasks = [
    '@apps/product#verify:bundle-budget',
    '@apps/product#verify:worker-bundle',
    '@apps/product#verify:worker-retirement',
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/command-scenarios-harness#test',
    '@product/command-scenarios-harness#test:unit:2',
    '@product/runtime-server#test',
    '@product/match-scenarios-harness#test',
    '@product/tools-harness#test',
    '@apps/product#tc',
    '@apps/product#lint',
    '@apps/product-api#lint',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/x',
    dependencies: taskId.includes('#verify:') ? [build] : [],
  }));
  const [shard1, shard2] = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, staleCosts)
  );
  const heavySuites = new Set([
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/command-scenarios-harness#test',
    '@product/command-scenarios-harness#test:unit:2',
    '@product/runtime-server#test',
    '@product/match-scenarios-harness#test',
  ]);
  const s1Heavy = (shard1 ?? []).filter((t) => heavySuites.has(t.taskId));
  const s2Heavy = (shard2 ?? []).filter((t) => heavySuites.has(t.taskId));
  expect(s1Heavy.length).toBeGreaterThanOrEqual(2);
  expect(s2Heavy.length).toBeGreaterThan(s1Heavy.length);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});
