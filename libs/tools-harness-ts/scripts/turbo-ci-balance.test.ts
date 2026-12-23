import { expect, test } from 'bun:test';
import { partitionPrTasks } from './turbo-ci-plan';

test('the product type check and slow suites get separate runners before lighter harness tests', () => {
  const heavy = [
    '@apps/product-ts#tc',
    '@libs/profile-harness-ts#test',
    '@libs/friends-harness-ts#test',
    '@libs/hearts-harness-ts#test',
    '@libs/tools-harness-ts#test',
  ];
  const tasks = [
    ...heavy,
    '@libs/account-privacy-harness-ts#test',
    '@libs/billing-harness-ts#test',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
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
    '@apps/product-ts#lint',
    '@libs/game-session-shared-ts#lint',
    '@libs/game-session-client-ts#lint',
    '@libs/game-matchmaking-client-ts#lint',
    '@libs/game-puzzle-client-ts#lint',
  ];
  const tasks = [
    ...expensive,
    ...Array.from(
      { length: 13 },
      (_, i) => '@libs/ui-' + String(i) + '-client-ts#lint'
    ),
    '@libs/chess-root-harness-ts#test',
    '@apps/product-ts#tc',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
    dependencies: [],
  }));
  const shards = expensive.map((_, i) =>
    partitionPrTasks(
      tasks,
      { index: i + 1, total: expensive.length },
      {
        '@apps/product-ts#lint': 50,
        '@libs/game-session-shared-ts#lint': 6,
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
  const build = '@apps/product-ts#build';
  const tasks = [
    '@apps/product-ts#verify:bundle-budget',
    '@apps/product-ts#verify:worker-bundle',
    '@apps/product-ts#verify:worker-retirement',
    '@libs/chess-root-harness-ts#test',
    '@libs/profile-harness-ts#test',
    '@libs/hearts-harness-ts#test',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
    dependencies: taskId.includes('#verify:') ? [build] : [],
  }));
  const plan = (input: typeof tasks) =>
    [1, 2, 3, 4].map((index) =>
      partitionPrTasks(input, { index, total: 4 }, { [build]: 22 })
    );
  const shards = plan(tasks);
  expect(shards).toEqual(plan([...tasks].reverse()));
  expect(shards[0]).toEqual(tasks.slice(0, 3));
  expect(shards.map((shard) => shard.length)).toEqual([3, 1, 1, 1]);
});

test('a heavy two-shard PR balances load evenly across both shards now that contracts run in parallel', () => {
  const costs: Record<string, number> = {
    '@libs/journey-scenarios-harness-ts#test': 81,
    '@libs/journey-scenarios-harness-ts#test:unit:1': 74,
    '@libs/journey-scenarios-harness-ts#test:unit:2': 77,
    '@libs/arcade-scenarios-harness-ts#test': 64,
    '@libs/game-scenarios-harness-ts#test': 62,
    '@libs/match-scenarios-harness-ts#test': 42,
    '@libs/turn-game-scenarios-harness-ts#test': 44,
    '@libs/puzzle-scenarios-harness-ts#test:unit:1': 32,
    '@libs/puzzle-scenarios-harness-ts#test:unit:2': 44,
    '@libs/synthetic-population-harness-ts#test': 40,
    '@libs/tools-harness-ts#test': 45,
    '@apps/product-ts#tc': 65,
    '@libs/light-cycles-harness-ts#tc': 45,
    '@libs/arcade-scenarios-harness-ts#tc': 40,
  };
  const tasks = Object.keys(costs).map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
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
  expect(Math.min(sum(shard1), sum(shard2))).toBeGreaterThan(200);
  expect(Math.abs(sum(shard1) - sum(shard2))).toBeLessThanOrEqual(120);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('slow harness lints and tools tests are spread across shards', () => {
  const tasks = [
    '@libs/journey-scenarios-harness-ts#test',
    '@libs/journey-scenarios-harness-ts#test:unit:1',
    '@libs/journey-scenarios-harness-ts#test:unit:2',
    '@libs/arcade-scenarios-harness-ts#test',
    '@libs/game-scenarios-harness-ts#test',
    '@libs/match-scenarios-harness-ts#test',
    '@libs/turn-game-scenarios-harness-ts#test',
    '@libs/tools-harness-ts#test',
    '@libs/games-harness-ts#lint',
    '@libs/light-cycles-harness-ts#lint',
    '@libs/game-scenarios-harness-ts#lint',
    '@libs/synthetic-population-harness-ts#lint',
    '@apps/product-ts#lint',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
    dependencies: [],
  }));
  const [shard1, shard2] = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, {})
  );
  const s1Ids = new Set((shard1 ?? []).map((t) => t.taskId));
  expect(
    s1Ids.has('@libs/games-harness-ts#lint') &&
      s1Ids.has('@libs/tools-harness-ts#test')
  ).toBe(false);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('two-shard server PRs spread scenario and runtime suites across both shards when recorded costs are stale or missing', () => {
  const build = '@apps/product-ts#build';
  const staleCosts: Record<string, number> = {
    [build]: 22,
    '@libs/journey-scenarios-harness-ts#test': 81,
    '@libs/journey-scenarios-harness-ts#test:unit:1': 74,
    '@libs/journey-scenarios-harness-ts#test:unit:2': 77,
    '@libs/command-scenarios-harness-ts#test': 65,
    '@libs/runtime-server-ts#test': 57,
    '@libs/match-scenarios-harness-ts#test': 42,
    '@libs/tools-harness-ts#test': 4,
    '@apps/product-ts#tc': 38,
    '@apps/product-ts#lint': 50,
    '@apps/product-api-ts#lint': 25,
  };
  const tasks = [
    '@apps/product-ts#verify:bundle-budget',
    '@apps/product-ts#verify:worker-bundle',
    '@apps/product-ts#verify:worker-retirement',
    '@libs/journey-scenarios-harness-ts#test',
    '@libs/journey-scenarios-harness-ts#test:unit:1',
    '@libs/journey-scenarios-harness-ts#test:unit:2',
    '@libs/command-scenarios-harness-ts#test',
    '@libs/command-scenarios-harness-ts#test:unit:2',
    '@libs/runtime-server-ts#test',
    '@libs/match-scenarios-harness-ts#test',
    '@libs/tools-harness-ts#test',
    '@apps/product-ts#tc',
    '@apps/product-ts#lint',
    '@apps/product-api-ts#lint',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
    dependencies: taskId.includes('#verify:') ? [build] : [],
  }));
  const [shard1, shard2] = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, staleCosts)
  );
  const heavySuites = new Set([
    '@libs/journey-scenarios-harness-ts#test',
    '@libs/journey-scenarios-harness-ts#test:unit:1',
    '@libs/journey-scenarios-harness-ts#test:unit:2',
    '@libs/command-scenarios-harness-ts#test',
    '@libs/command-scenarios-harness-ts#test:unit:2',
    '@libs/runtime-server-ts#test',
    '@libs/match-scenarios-harness-ts#test',
  ]);
  const s1Heavy = (shard1 ?? []).filter((t) => heavySuites.has(t.taskId));
  const s2Heavy = (shard2 ?? []).filter((t) => heavySuites.has(t.taskId));
  expect(s1Heavy.length).toBeGreaterThanOrEqual(2);
  expect(s2Heavy.length).toBeGreaterThanOrEqual(2);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('twelve-shard PR plans keep shard 1 busy, spread heavy suites, and group web-build checks', () => {
  const build = '@apps/product-ts#build';
  const webChecks = [
    '@apps/product-ts#verify:bundle-budget',
    '@apps/product-ts#verify:worker-bundle',
    '@apps/product-ts#verify:worker-retirement',
  ];
  const heavySuites = [
    '@libs/journey-scenarios-harness-ts#test',
    '@libs/journey-scenarios-harness-ts#test:unit:1',
    '@libs/journey-scenarios-harness-ts#test:unit:2',
    '@libs/match-scenarios-harness-ts#test',
    '@libs/membership-scenarios-harness-ts#test',
    '@libs/command-scenarios-harness-ts#test:unit:2',
  ];
  const filler = Array.from(
    { length: 24 },
    (_, i) => `@libs/filler-${String(i)}-shared-ts#lint`
  );
  const allIds = [...webChecks, ...heavySuites, ...filler];
  const tasks = allIds.map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
    dependencies: webChecks.includes(taskId) ? [build] : [],
  }));
  const shards = Array.from({ length: 12 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 12 }, { [build]: 22 })
  );
  expect(shards[0]?.length).toBeGreaterThan(0);
  for (const shard of shards) {
    expect(
      shard.filter((task) => heavySuites.includes(task.taskId)).length
    ).toBeLessThanOrEqual(1);
  }
  const webShards = shards.filter((shard) =>
    shard.some((task) => webChecks.includes(task.taskId))
  );
  expect(webShards).toHaveLength(1);
  expect(
    webShards[0]
      ?.filter((task) => webChecks.includes(task.taskId))
      .map((task) => task.taskId)
      .sort()
  ).toEqual([...webChecks].sort());
  expect(
    shards
      .flat()
      .map((task) => task.taskId)
      .sort()
  ).toEqual([...allIds].sort());
});

function shardWith(
  shards: readonly (readonly { readonly taskId: string }[])[],
  taskId: string
) {
  return shards.find((shard) => shard.some((task) => task.taskId === taskId));
}

test('twelve-shard PR plans isolate heavy lint from heavy suites and send cheap lints to lighter shards', () => {
  const heavy = [
    '@libs/journey-scenarios-harness-ts#test',
    '@libs/journey-scenarios-harness-ts#test:unit:1',
    '@libs/journey-scenarios-harness-ts#test:unit:2',
    '@libs/journey-scenarios-harness-ts#test:unit:3',
    '@libs/journey-scenarios-harness-ts#test:unit:4',
    '@libs/command-scenarios-harness-ts#test:unit:2',
    '@libs/command-scenarios-harness-ts#test',
    '@libs/match-scenarios-harness-ts#test',
    '@libs/friends-harness-ts#test',
    '@libs/tools-harness-ts#test',
    '@libs/games-harness-ts#lint',
    '@libs/tools-harness-ts#lint',
  ];
  const cheapLints = Array.from(
    { length: 60 },
    (_, i) => `@libs/cheap-${String(i)}-shared-ts#lint`
  );
  const allIds = [...heavy, ...cheapLints];
  const tasks = allIds.map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'libs/x',
    dependencies: [],
  }));
  const shards = Array.from({ length: 12 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 12 }, {})
  );
  for (const shard of shards)
    expect(shard.filter((task) => heavy.includes(task.taskId))).toHaveLength(1);
  const toolsLintShard = shardWith(shards, '@libs/tools-harness-ts#lint');
  expect(
    toolsLintShard?.some((task) =>
      task.taskId.startsWith('@libs/journey-scenarios-harness-ts#test')
    )
  ).toBe(false);
  const heaviest = shardWith(
    shards,
    '@libs/command-scenarios-harness-ts#test:unit:2'
  );
  const lightest = shardWith(
    shards,
    '@libs/journey-scenarios-harness-ts#test:unit:4'
  );
  expect(heaviest?.length).toBeLessThan(lightest?.length ?? 0);
  expect(
    shards
      .flat()
      .map((task) => task.taskId)
      .sort()
  ).toEqual([...allIds].sort());
});
