import { describe, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { parsePrShard, partitionPrTasks, planOrNull } from './turbo-ci-plan';
import {
  type DryRunTask,
  projectTurboDryRun,
} from './turbo-dry-run-projection';

const ROOT = join(import.meta.dirname, '../../../..');

function fixtureDryRun() {
  const dryRunJson = JSON.stringify({
    tasks: [
      {
        taskId: '@platform/workspace-cli-harness#tc',
        hash: 'h1',
        command: 'bun run tc',
        directory: 'platform/build/workspace-cli-harness',
        dependencies: [],
        inputs: { 'scripts/a.ts': '1' },
        cache: { status: 'MISS' },
      },
      {
        taskId: '@platform/workspace-cli-harness#lint',
        hash: 'h2',
        command: 'bun run lint',
        directory: 'platform/build/workspace-cli-harness',
        dependencies: [],
        inputs: { 'scripts/a.ts': '1' },
        cache: { status: 'MISS' },
      },
      {
        taskId: '@apps/stack#tc',
        hash: 'h3',
        command: 'bun run tc',
        directory: 'apps/stack',
        dependencies: [],
        inputs: { 'src/a.ts': '1' },
        cache: { status: 'MISS' },
      },
      {
        taskId: '@platform/ui-testing-bun-webview-server#test',
        hash: 'h4',
        command: 'bun test',
        directory: 'platform/testing/ui-testing-bun-webview-server',
        dependencies: [],
        inputs: { 'src/v.ts': '1' },
        cache: { status: 'MISS' },
      },
    ],
    globalCacheInputs: { files: { 'tsconfig.base.json': 'h' } },
  });
  return {
    ...projectTurboDryRun([dryRunJson], ['tsconfig.base.json']),
    outputBytes: dryRunJson.length,
  };
}

describe('turbo-ci-plan honest PR planning', () => {
  test('never drops uncached PR tasks for compute budget and warns on structural deferrals', async () => {
    const writes: string[] = [];
    const spy = spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      const plan = await planOrNull({
        runArgs: ['run', 'verify:ci'],
        cache: 'local:rw',
        env: {},
        changes: [{ path: 'tsconfig.base.json', deleted: false }],
        root: ROOT,
        captureDryRun: fixtureDryRun,
      });
      expect(plan?.toExecute.map((t) => t.taskId)).toEqual([
        '@platform/workspace-cli-harness#tc',
        '@platform/workspace-cli-harness#lint',
        '@apps/stack#tc',
      ]);
      const output = writes.join('');
      expect(output).not.toContain('outside PR compute budget');
      expect(output).toContain('::warning::');
      expect(output).toContain('@platform/ui-testing-bun-webview-server#test');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('turbo-ci-plan PR sharding', () => {
  test('parsePrShard parses valid specs, returns null when unset, and throws on invalid input', () => {
    expect(parsePrShard(undefined)).toBe(null);
    expect(parsePrShard('   ')).toBe(null);
    expect(parsePrShard('2/4')).toEqual({ index: 2, total: 4 });
    expect(() => parsePrShard('0/2')).toThrow('VERIFY_PR_SHARD');
    expect(() => parsePrShard('3/2')).toThrow('exceeds total');
    expect(() => parsePrShard('bad')).toThrow('VERIFY_PR_SHARD');
  });

  test('partitionPrTasks distributes tasks by LPT load without overlap or omission', () => {
    const tasks: DryRunTask[] = ['a', 'b', 'c', 'd'].map((name) => ({
      taskId: `@product/${name}#test`,
      hash: name,
      command: 'bun test',
      directory: `product/play/${name}`,
      dependencies: [],
    }));
    const costs = {
      '@product/a#test': 40,
      '@product/b#test': 32,
      '@product/c#test': 24,
      '@product/d#test': 20,
    };
    const s1 = partitionPrTasks(tasks, { index: 1, total: 2 }, costs).map(
      (t) => t.taskId
    );
    const s2 = partitionPrTasks(tasks, { index: 2, total: 2 }, costs).map(
      (t) => t.taskId
    );
    expect(s1).toEqual(['@product/a#test', '@product/d#test']);
    expect(s2).toEqual(['@product/b#test', '@product/c#test']);
    expect([...s1, ...s2].sort()).toEqual(tasks.map((t) => t.taskId).sort());
  });
});

describe('turbo-ci-plan unmeasured task costs', () => {
  test('partitionPrTasks weights unmeasured tc tasks above lint tasks across shards', () => {
    const tasks: DryRunTask[] = [
      '@product/a#lint',
      '@product/b#tc',
      '@product/c#lint',
      '@product/d#tc',
    ].map((taskId) => ({
      taskId,
      hash: taskId,
      command: 'bun run',
      directory: 'product/play/x',
      dependencies: [],
    }));
    const s1 = partitionPrTasks(tasks, { index: 1, total: 2 }, {}).map(
      (t) => t.taskId
    );
    const s2 = partitionPrTasks(tasks, { index: 2, total: 2 }, {}).map(
      (t) => t.taskId
    );
    expect(s1).toEqual(['@product/b#tc', '@product/a#lint']);
    expect(s2).toEqual(['@product/d#tc', '@product/c#lint']);
  });

  test('partitionPrTasks weights unmeasured verify:bundle-budget ahead of lint tasks', () => {
    const tasks: DryRunTask[] = [
      '@product/a#lint',
      '@apps/stack#verify:bundle-budget',
      '@product/b#lint',
      '@product/c#tc',
    ].map((taskId) => ({
      taskId,
      hash: taskId,
      command: 'bun run',
      directory: 'product/play/x',
      dependencies: [],
    }));
    const s1 = partitionPrTasks(tasks, { index: 1, total: 2 }, {}).map(
      (t) => t.taskId
    );
    const s2 = partitionPrTasks(tasks, { index: 2, total: 2 }, {}).map(
      (t) => t.taskId
    );
    expect(s1).toEqual(['@apps/stack#verify:bundle-budget', '@product/b#lint']);
    expect(s2).toEqual(['@product/c#tc', '@product/a#lint']);
  });
});

describe('turbo-ci-plan task cost floors', () => {
  test('partitionPrTasks isolates tools-harness-ts#test using its floor even when recorded low', () => {
    const tasks: DryRunTask[] = [
      '@platform/workspace-cli-harness#test',
      '@product/a#tc',
      '@product/b#tc',
      '@product/c#lint',
    ].map((taskId) => ({
      taskId,
      hash: taskId,
      command: 'bun run',
      directory: 'product/play/x',
      dependencies: [],
    }));
    const recorded = {
      '@platform/workspace-cli-harness#test': 4,
      '@product/a#tc': 15,
      '@product/b#tc': 15,
      '@product/c#lint': 4,
    };
    const s1 = partitionPrTasks(tasks, { index: 1, total: 2 }, recorded).map(
      (t) => t.taskId
    );
    const s2 = partitionPrTasks(tasks, { index: 2, total: 2 }, recorded).map(
      (t) => t.taskId
    );
    expect(s1).toEqual(['@platform/workspace-cli-harness#test']);
    expect(s2).toEqual(['@product/a#tc', '@product/b#tc', '@product/c#lint']);
  });

  test('partitionPrTasks enforces type floors when stale recorded costs are low', () => {
    const tasks: DryRunTask[] = [
      '@product/a#lint',
      '@product/b#tc',
      '@product/c#lint',
      '@product/d#tc',
    ].map((taskId) => ({
      taskId,
      hash: taskId,
      command: 'bun run',
      directory: 'product/play/x',
      dependencies: [],
    }));
    const stale = {
      '@product/a#lint': 4,
      '@product/b#tc': 4,
      '@product/c#lint': 4,
      '@product/d#tc': 4,
    };
    const s1 = partitionPrTasks(tasks, { index: 1, total: 2 }, stale).map(
      (t) => t.taskId
    );
    const s2 = partitionPrTasks(tasks, { index: 2, total: 2 }, stale).map(
      (t) => t.taskId
    );
    expect(s1).toEqual(['@product/b#tc', '@product/a#lint']);
    expect(s2).toEqual(['@product/d#tc', '@product/c#lint']);
  });
});

function executedIds(
  plan: Awaited<ReturnType<typeof planOrNull>>
): readonly string[] {
  return plan?.toExecute.map((task) => task.taskId) ?? [];
}

describe('turbo-ci-plan sharded planOrNull', () => {
  test('planOrNull across shards covers every selected task cleanly', async () => {
    const spy = spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const shards = await Promise.all(
        ['1/2', '2/2'].map((spec) =>
          planOrNull({
            runArgs: ['run', 'verify:ci'],
            cache: 'local:rw',
            env: { VERIFY_PR_SHARD: spec },
            changes: [{ path: 'tsconfig.base.json', deleted: false }],
            root: ROOT,
            captureDryRun: fixtureDryRun,
          })
        )
      );
      const ids = shards.flatMap(executedIds);
      expect(ids.sort()).toEqual([
        '@apps/stack#tc',
        '@platform/workspace-cli-harness#lint',
        '@platform/workspace-cli-harness#tc',
      ]);
      expect(new Set(ids).size).toBe(3);
    } finally {
      spy.mockRestore();
    }
  });
});

test('large app and harness type checks occupy separate runners before sharing one', () => {
  const names = ['games', 'battleship', 'connect-four', 'numberlink'];
  const total = names.length + 1;
  const tasks: DryRunTask[] = [
    '@platform/workspace-cli-harness#test',
    '@apps/stack#verify:worker-bundle',
    '@apps/stack#tc',
    ...names.map((name) => '@product/' + name + '-harness#tc'),
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = Array.from({ length: total }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total }, {})
  );
  for (const shard of shards)
    expect(shard.filter((task) => task.taskId.endsWith('#tc'))).toHaveLength(1);
  expect(
    shards
      .flat()
      .map((t) => t.taskId)
      .sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
  for (const [index, bucket] of shards.entries()) {
    expect(
      partitionPrTasks([...tasks].reverse(), { index: index + 1, total }, {})
    ).toEqual(bucket);
  }
});

test.each([
  '@product/connect-four-harness#test',
  '@product/game-matchmaking-harness#test',
])(
  'slow suites including %s spread across runners and the longest avoids preflight',
  (suite) => {
    const tasks = [
      '@product/quoridor-harness#test',
      '@product/battleship-client#test',
      '@product/game-plugins-harness#tc',
      '@product/light-cycles-harness#tc',
      '@product/chess-root-harness#test',
      suite,
    ].map((taskId) => ({
      taskId,
      hash: taskId,
      command: 'bun run',
      directory: 'product/play/x',
      dependencies: [],
    }));
    const shards = Array.from({ length: 4 }, (_, i) =>
      partitionPrTasks(tasks, { index: i + 1, total: 4 }, {})
    );
    for (const shard of shards)
      expect(
        shard.filter((task) => task.taskId.endsWith('#test'))
      ).toHaveLength(1);
    expect(shards[0]?.map((task) => task.taskId)).not.toContain(
      '@product/quoridor-harness#test'
    );
    expect(shards.flat()).toHaveLength(tasks.length);
  }
);

test('all PR checks consuming the same web build run on one shard', () => {
  const tasks = ['bundle-budget', 'worker-bundle', 'worker-retirement'].map(
    (name) => ({
      taskId: '@apps/stack#verify:' + name,
      hash: name,
      command: 'bun run',
      directory: 'apps/stack',
      dependencies: ['@apps/stack#build'],
    })
  );
  const shards = Array.from({ length: 4 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 4 }, {})
  );
  expect(shards.filter((shard) => shard.length > 0)).toHaveLength(1);
  expect(
    shards
      .flat()
      .map((t) => t.taskId)
      .sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('cached shared libraries cannot crowd client type checks onto the same runner', () => {
  const clients = ['spaces', 'chess-root', 'numberlink', 'friends'];
  const tasks = [
    ...clients.map((name) => '@product/' + name + '-client#tc'),
    ...clients.map((name) => '@product/' + name + '-shared#tc'),
    '@platform/workspace-cli-harness#test',
    '@product/game-plugins-harness#tc',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = clients.map((_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: clients.length }, {})
  );
  for (const shard of shards)
    expect(
      shard.filter((task) => task.taskId.endsWith('-client#tc'))
    ).toHaveLength(1);
  expect(
    shards
      .flat()
      .map((t) => t.taskId)
      .sort()
  ).toEqual(tasks.map((t) => t.taskId).sort());
});

test('the root harness gets a runner before client lint checks fill it', () => {
  const tasks = [
    '@product/test-world-harness#tc',
    '@product/alpha-harness#tc',
    '@product/beta-harness#tc',
    '@product/gamma-harness#tc',
    ...['a', 'b', 'c', 'd'].map((name) => '@product/' + name + '-client#lint'),
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = Array.from({ length: 4 }, (_, i) =>
    partitionPrTasks(tasks, { index: i + 1, total: 4 }, {})
  );
  for (const shard of shards)
    expect(
      shard.filter((task) => task.taskId.endsWith('-client#lint'))
    ).toHaveLength(1);
});

test('a cold suite and its type check use different runners at similar load', () => {
  const tasks = [
    '@product/battleship-client#test',
    '@product/quoridor-harness#test',
    '@product/quoridor-harness#tc',
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: 'bun run',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, {})
  );
  for (const shard of shards)
    expect(
      shard.filter((task) =>
        task.taskId.startsWith('@product/quoridor-harness#')
      )
    ).toHaveLength(1);
});

test('nested Bun workers leave room for the other checks on a cold runner', () => {
  const parallel = '@product/chess-board-harness#test';
  const tasks = [
    parallel,
    ...['a', 'b', 'c', 'd'].map((name) => '@product/' + name + '-harness#test'),
    ...['e', 'f', 'g'].map((name) => '@product/' + name + '-harness#tc'),
  ].map((taskId) => ({
    taskId,
    hash: taskId,
    command: taskId === parallel ? 'bun test --parallel=3 tests' : 'bun test',
    directory: 'product/play/x',
    dependencies: [],
  }));
  const shards = [1, 2, 3, 4].map((index) =>
    partitionPrTasks(tasks, { index, total: 4 }, {})
  );
  expect(
    shards
      .find((bucket) => bucket.some((task) => task.taskId === parallel))
      ?.map((task) => task.taskId)
  ).toEqual([parallel]);
  expect(
    shards
      .flat()
      .map((task) => task.taskId)
      .sort()
  ).toEqual(tasks.map((task) => task.taskId).sort());
});

test('parallel Bun suites still share the remaining runner capacity with small checks', () => {
  const tasks = Array.from({ length: 41 }, (_, index) => {
    const taskId =
      index === 0
        ? '@product/chess-board-harness#test'
        : '@product/feature-' + String(index) + '-client#lint';
    return {
      taskId,
      hash: taskId,
      command: index === 0 ? 'bun test --parallel=3 tests' : 'bun run lint',
      directory: 'product/play/x',
      dependencies: [],
    };
  });
  const shards = [1, 2].map((index) =>
    partitionPrTasks(tasks, { index, total: 2 }, {})
  );
  const counts = shards.map(
    (bucket) => bucket.filter((task) => task.taskId.endsWith('#lint')).length
  );
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(12);
});
