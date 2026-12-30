import { expect, test } from 'bun:test';
import { partitionPrTasks } from './turbo-ci-plan';

test('the product type check and slow suites get separate runners before lighter harness tests', () => {
  const heavy = [
    '@apps/stack#tc',
    '@product/profile-harness#test',
    '@product/friends-harness#test',
    '@product/hearts-harness#test',
    '@platform/workspace-cli-harness#test',
  ];
  const tasks = [
    ...heavy,
    '@product/account-privacy-harness#test',
    '@product/billing-harness#test',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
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
    '@apps/stack#lint',
    '@product/game-session-shared#lint',
    '@product/game-session-client#lint',
    '@product/game-matchmaking-client#lint',
    '@product/game-puzzle-client#lint',
  ];
  const tasks = [
    ...expensive,
    ...Array.from(
      { length: 13 },
      (_, i) => '@product/ui-' + String(i) + '-client-ts#lint'
    ),
    '@product/chess-root-harness#test',
    '@apps/stack#tc',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = expensive.map((_, i) =>
    partitionPrTasks(
      tasks,
      { index: i + 1, total: expensive.length },
      {
        '@apps/stack#lint': 50,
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
  const build = '@apps/stack#build';
  const tasks = [
    '@apps/stack#verify:bundle-budget',
    '@apps/stack#verify:worker-bundle',
    '@apps/stack#verify:worker-retirement',
    '@product/chess-root-harness#test',
    '@product/profile-harness#test',
    '@product/hearts-harness#test',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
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
    '@product/journey-scenarios-harness#test': 81,
    '@product/journey-scenarios-harness#test:unit:1': 74,
    '@product/journey-scenarios-harness#test:unit:2': 77,
    '@product/arcade-scenarios-harness#test': 64,
    '@product/game-scenarios-harness#test': 62,
    '@product/match-scenarios-harness#test': 42,
    '@product/turn-game-scenarios-harness#test': 44,
    '@product/puzzle-scenarios-harness#test:unit:1': 32,
    '@product/puzzle-scenarios-harness#test:unit:2': 44,
    '@platform/workspace-cli-harness#test': 45,
    '@apps/stack#tc': 65,
    '@product/light-cycles-harness#tc': 45,
    '@product/arcade-scenarios-harness#tc': 40,
  };
  const tasks = Object.keys(costs).map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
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
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/arcade-scenarios-harness#test',
    '@product/game-scenarios-harness#test',
    '@product/match-scenarios-harness#test',
    '@product/turn-game-scenarios-harness#test',
    '@platform/workspace-cli-harness#test',
    '@product/game-plugins-harness#lint',
    '@product/light-cycles-harness#lint',
    '@product/game-scenarios-harness#lint',
    '@apps/stack#lint',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const [shard1, shard2] = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, {})
  );
  const s1Ids = new Set((shard1 ?? []).map((t) => t.taskId));
  expect(
    s1Ids.has('@product/game-plugins-harness#lint') &&
      s1Ids.has('@platform/workspace-cli-harness#test')
  ).toBe(false);
  expect(
    [...(shard1 ?? []), ...(shard2 ?? [])].map((t) => t.taskId).sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('two-shard server PRs spread scenario and runtime suites across both shards when recorded costs are stale or missing', () => {
  const build = '@apps/stack#build';
  const staleCosts: Record<string, number> = {
    [build]: 22,
    '@product/journey-scenarios-harness#test': 81,
    '@product/journey-scenarios-harness#test:unit:1': 74,
    '@product/journey-scenarios-harness#test:unit:2': 77,
    '@product/command-scenarios-harness#test': 65,
    '@product/app-shell-server#test': 57,
    '@product/match-scenarios-harness#test': 42,
    '@platform/workspace-cli-harness#test': 4,
    '@apps/stack#tc': 38,
    '@apps/stack#lint': 50,
    '@apps/api#lint': 25,
  };
  const tasks = [
    '@apps/stack#verify:bundle-budget',
    '@apps/stack#verify:worker-bundle',
    '@apps/stack#verify:worker-retirement',
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/command-scenarios-harness#test',
    '@product/command-scenarios-harness#test:unit:1',
    '@product/app-shell-server#test',
    '@product/match-scenarios-harness#test',
    '@platform/workspace-cli-harness#test',
    '@apps/stack#tc',
    '@apps/stack#lint',
    '@apps/api#lint',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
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
    '@product/command-scenarios-harness#test:unit:1',
    '@product/app-shell-server#test',
    '@product/match-scenarios-harness#test',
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
  const build = '@apps/stack#build';
  const webChecks = [
    '@apps/stack#verify:bundle-budget',
    '@apps/stack#verify:worker-bundle',
    '@apps/stack#verify:worker-retirement',
  ];
  const heavySuites = [
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/match-scenarios-harness#test',
    '@product/subscription-scenarios-harness#test',
    '@product/command-scenarios-harness#test:unit:1',
  ];
  const filler = Array.from(
    { length: 24 },
    (_, i) => `@product/filler-${String(i)}-shared-ts#lint`
  );
  const allIds = [...webChecks, ...heavySuites, ...filler];
  const tasks = allIds.map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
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
    '@product/journey-scenarios-harness#test',
    '@product/journey-scenarios-harness#test:unit:1',
    '@product/journey-scenarios-harness#test:unit:2',
    '@product/journey-scenarios-harness#test:unit:3',
    '@product/journey-scenarios-harness#test:unit:4',
    '@product/command-scenarios-harness#test:unit:1',
    '@product/command-scenarios-harness#test',
    '@product/match-scenarios-harness#test',
    '@product/friends-harness#test',
    '@platform/workspace-cli-harness#test',
    '@product/game-plugins-harness#lint',
    '@platform/workspace-cli-harness#lint',
  ];
  const cheapLints = Array.from(
    { length: 60 },
    (_, i) => `@product/cheap-${String(i)}-shared-ts#lint`
  );
  const allIds = [...heavy, ...cheapLints];
  const tasks = allIds.map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = Array.from({ length: 12 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 12 }, {})
  );
  for (const shard of shards)
    expect(shard.filter((task) => heavy.includes(task.taskId))).toHaveLength(1);
  const toolsLintShard = shardWith(
    shards,
    '@platform/workspace-cli-harness#lint'
  );
  expect(
    toolsLintShard?.some((task) =>
      task.taskId.startsWith('@product/journey-scenarios-harness#test')
    )
  ).toBe(false);
  const heaviest = shardWith(
    shards,
    '@product/command-scenarios-harness#test:unit:1'
  );
  const lightest = shardWith(
    shards,
    '@product/journey-scenarios-harness#test:unit:4'
  );
  expect(heaviest?.length).toBeLessThan(lightest?.length ?? 0);
  expect(
    shards
      .flat()
      .map((task) => task.taskId)
      .sort()
  ).toEqual([...allIds].sort());
});

test('the shard holding the shared type check takes no long suite in any round', () => {
  const sharedCheck = '@platform/a11y-shared#tc';
  const suites = Array.from(
    { length: 35 },
    (_, i) => `@product/suite-${String(i)}-harness#test`
  );
  const lints = Array.from(
    { length: 200 },
    (_, i) => `@product/cheap-${String(i)}-shared#lint`
  );
  const allIds = [sharedCheck, ...suites, ...lints];
  const tasks = allIds.map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const costs = {
    [sharedCheck]: 194,
    ...Object.fromEntries(suites.map((taskId) => [taskId, 55])),
  };
  const shards = Array.from({ length: 12 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 12 }, costs)
  );
  const holder = shardWith(shards, sharedCheck);
  expect(holder?.filter((task) => suites.includes(task.taskId))).toEqual([]);
  for (const shard of shards)
    expect(
      shard.filter((task) => suites.includes(task.taskId)).length
    ).toBeLessThanOrEqual(4);
  expect(
    shards
      .flat()
      .map((task) => task.taskId)
      .sort()
  ).toEqual([...allIds].sort());
});

test.each([
  [90, 80, 70],
  [0, 0, 0],
])(
  'harness parts prefer separate runners with similar loads (estimates %i, %i, %i)',
  (first, second, third) => {
    const suite = '@product/example-harness#test';
    const check = '@platform/example-shared#tc';
    const costs = {
      [check]: 300,
      '@product/first-harness#test': 115,
      '@product/second-harness#test': 110,
      [suite]: 100,
      [`${suite}:unit:1`]: first,
      [`${suite}:unit:2`]: second,
      [`${suite}:unit:3`]: third,
    };
    const tasks = Object.keys(costs).map((taskId) => ({
      taskId,
      hash: taskId,
      command: 'bun test',
    }));
    const shards = [1, 2, 3, 4].map((index) =>
      partitionPrTasks(tasks, { index, total: 4 }, costs)
    );
    expect(
      shards
        .flat()
        .map((task) => task.taskId)
        .sort()
    ).toEqual(Object.keys(costs).sort());
    expect(shardWith(shards, check)).toHaveLength(1);
    expect(shardWith(shards, suite)?.map((task) => task.taskId)).toEqual([
      suite,
      `${suite}:unit:3`,
    ]);
    expect(shardWith(shards, `${suite}:unit:1`)).not.toBe(
      shardWith(shards, `${suite}:unit:2`)
    );
  }
);

test('long suites are shared out by time around the shared type check', () => {
  const sharedCheck = '@platform/a11y-shared#tc';
  const suiteSeconds = [
    115, 105, 104, 96, 91, 90, 85, 85, 85, 81, 80, 80, 77, 77, 75, 73, 73, 73,
    65, 64, 62, 56, 55, 55, 55, 55, 52, 48, 47, 47, 47, 45, 45, 44, 42, 41, 40,
    40, 40, 38, 31, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ];
  const suites = Object.fromEntries(
    suiteSeconds.map((seconds, i) => [
      `@product/suite-${String(i)}-${i % 14 === 0 ? 'server' : 'harness'}#test`,
      seconds,
    ])
  );
  const lints = Array.from(
    { length: 300 },
    (_, i) => `@product/cheap-${String(i)}-shared#lint`
  );
  const costs = { [sharedCheck]: 314, ...suites };
  const tasks = [...Object.keys(costs), ...lints].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const suiteTotals = Array.from({ length: 12 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 12 }, costs)
  )
    .filter((shard) => !shard.some((task) => task.taskId === sharedCheck))
    .map((shard) =>
      shard.reduce((sum, task) => sum + (suites[task.taskId] ?? 0), 0)
    );
  expect(suiteTotals).toHaveLength(11);
  expect(
    Math.max(...suiteTotals) - Math.min(...suiteTotals)
  ).toBeLessThanOrEqual(30);
});
