import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import {
  type Change,
  describePrSelection,
  localPrChanges,
  PR_TASK_SECONDS,
  prChanges,
  selectPrTasks,
} from './pr-selection';
import { projectTurboDryRun } from './turbo-dry-run-projection';

type Task = {
  readonly taskId: string;
  readonly directory: string;
  readonly inputs?: readonly string[];
  readonly dependencies?: readonly string[];
  readonly command?: string;
};

const NO_OP = '<NONEXISTENT>';
const SOURCE_A = ['package.json', 'src/a.ts'];
const SOURCE_B = ['package.json', 'src/b.ts'];
const SECRETS = '@product/tools-harness#verify:secrets';
const ACTIONLINT = '@product/tools-harness#verify:actionlint';

const GRAPH: readonly Task[] = [
  { taskId: '@x/a#src', directory: 'product/a', inputs: SOURCE_A, command: NO_OP },
  {
    taskId: '@x/a#tc',
    directory: 'product/a',
    inputs: [...SOURCE_A, 'tests/a.test.ts'],
  },
  {
    taskId: '@x/a#lint',
    directory: 'product/a',
    inputs: [
      ...SOURCE_A,
      'tests/a.test.ts',
      '../tools-harness/biome-plugins/no-bare-io.grit',
    ],
  },
  {
    taskId: '@x/a#test',
    directory: 'product/a',
    inputs: [...SOURCE_A, 'tests/a.test.ts'],
  },
  {
    taskId: '@x/a#test:unit:1',
    directory: 'product/a',
    inputs: SOURCE_A,
    command: NO_OP,
  },
  {
    taskId: '@x/b#src',
    directory: 'product/b',
    inputs: SOURCE_B,
    dependencies: ['@x/a#src'],
    command: NO_OP,
  },
  {
    taskId: '@x/b#tc',
    directory: 'product/b',
    inputs: SOURCE_B,
    dependencies: ['@x/a#src'],
  },
  {
    taskId: '@x/b#test',
    directory: 'product/b',
    inputs: SOURCE_B,
    dependencies: ['@x/a#src'],
  },
  { taskId: '@x/c#tc', directory: 'platform/c', inputs: ['src/c.ts'] },
  { taskId: '@x/c#test', directory: 'platform/c', inputs: ['src/c.ts'] },
  { taskId: '@x/slow#test', directory: 'platform/slow', inputs: ['src/slow.ts'] },
  {
    taskId: '@x/ui#storybook:build',
    directory: 'platform/ui',
    inputs: ['src/ui.tsx'],
  },
  {
    taskId: '@x/ui#test',
    directory: 'platform/ui',
    inputs: ['src/ui.tsx'],
    dependencies: ['@x/ui#storybook:build'],
  },
  {
    taskId: '@platform/ui-testing-bun-webview-server#test',
    directory: 'platform/ui-testing-bun-webview-server',
    inputs: ['src/view.ts'],
  },
  {
    taskId: '@platform/quint-server#test',
    directory: 'platform/quint-server',
    inputs: ['src/quint.ts'],
  },
  {
    taskId: SECRETS,
    directory: 'product/tools-harness',
    inputs: ['scripts/verify-secrets.ts'],
  },
  {
    taskId: ACTIONLINT,
    directory: 'product/tools-harness',
    inputs: ['../../.github/workflows/verify-pr.yml'],
  },
];
const PACKAGES = new Set([
  'product/a',
  'product/b',
  'platform/c',
  'platform/slow',
  'platform/ui',
  'platform/ui-testing-bun-webview-server',
  'platform/quint-server',
  'product/tools-harness',
]);
const COSTS = { '@x/slow#test': PR_TASK_SECONDS + 1, '@x/c#test': 3 };

function select(changes: readonly Change[]) {
  const source = JSON.stringify({
    tasks: GRAPH.map((task) => ({
      taskId: task.taskId,
      hash: task.taskId,
      command: task.command ?? 'bun run task',
      directory: task.directory,
      dependencies: task.dependencies ?? [],
      inputs: Object.fromEntries(
        (task.inputs ?? []).map((path) => [path, 'h'])
      ),
    })),
    globalCacheInputs: { files: { 'tsconfig.base.json': 'h' } },
  });
  const dryRun = projectTurboDryRun(
    [source],
    changes.map((change) => change.path)
  );
  return selectPrTasks(dryRun, changes, { packages: PACKAGES, costs: COSTS });
}

function verified(...paths: readonly string[]): string[] {
  return select(paths.map((path) => ({ path, deleted: false }))).tasks.map(
    (task) => task.taskId
  );
}

test('a source change verifies its package and every dependent, and nothing else', () => {
  expect(verified('product/a/src/a.ts')).toEqual([
    '@x/a#tc',
    '@x/a#lint',
    '@x/a#test',
    '@x/b#tc',
    '@x/b#test',
    SECRETS,
  ]);
});

test('a test-only change verifies only its own package', () => {
  expect(verified('product/a/tests/a.test.ts')).toEqual([
    '@x/a#tc',
    '@x/a#lint',
    '@x/a#test',
    SECRETS,
  ]);
});

test('a shared input outside the package reaches the tasks that declare it', () => {
  expect(
    verified('product/tools-harness/biome-plugins/no-bare-io.grit')
  ).toEqual(['@x/a#lint', SECRETS]);
  expect(verified('.github/workflows/verify-pr.yml')).toEqual([
    SECRETS,
    ACTIONLINT,
  ]);
});

test('every pull request scans its commits for secrets, even one that changes only documentation', () => {
  expect(verified()).toEqual([SECRETS]);
  expect(verified('README.md', 'docs/CI_STAGE_POLICY.md')).toEqual([SECRETS]);
});

test('a deleted file or changed task definitions reach their package and its dependents', () => {
  expect(
    select([{ path: 'product/a/src/old.ts', deleted: true }]).tasks.map(
      (task) => task.taskId
    )
  ).toEqual(verified('product/a/src/a.ts'));
  expect(verified('platform/c/turbo.json')).toEqual([
    '@x/c#tc',
    '@x/c#test',
    SECRETS,
  ]);
});

test('root configuration, global inputs and deletions outside every package reach every task', () => {
  const everyTask = [
    '@x/a#tc',
    '@x/a#lint',
    '@x/a#test',
    '@x/b#tc',
    '@x/b#test',
    '@x/c#tc',
    '@x/c#test',
    SECRETS,
    ACTIONLINT,
  ];
  for (const change of [
    { path: 'bun.lock', deleted: false },
    { path: 'package.json', deleted: false },
    { path: 'turbo.json', deleted: false },
    { path: 'bunfig.toml', deleted: false },
    { path: 'tsconfig.base.json', deleted: false },
    { path: 'specs/games/old.feature', deleted: true },
    { path: 'product/removed/src/index.ts', deleted: true },
  ]) {
    const selection = select([change]);
    expect(selection.everything).toContain(change.path);
    expect(selection.tasks.map((task) => task.taskId)).toEqual(everyTask);
  }
});

test('a task that cannot finish inside the job waits for Release', () => {
  const selection = select([{ path: 'turbo.json', deleted: false }]);
  expect(selection.deferred).toEqual([
    ['@x/slow#test', `measured ${String(PR_TASK_SECONDS + 1)}s`],
    ['@x/ui#test', 'needs @x/ui#storybook:build first'],
    ['@platform/ui-testing-bun-webview-server#test', 'drives a browser'],
    ['@platform/quint-server#test', 'runs the model-checking solver'],
  ]);
});

test('more changes never verify less', () => {
  const paths = [
    'product/a/src/a.ts',
    'product/a/tests/a.test.ts',
    'product/b/src/b.ts',
    'platform/c/src/c.ts',
    'platform/c/turbo.json',
    'platform/slow/src/slow.ts',
    'platform/ui/src/ui.tsx',
    'product/tools-harness/biome-plugins/no-bare-io.grit',
    '.github/workflows/verify-pr.yml',
    'README.md',
    'bun.lock',
    'specs/games/old.feature',
  ];
  const change = fc.record({
    path: fc.constantFrom(...paths),
    deleted: fc.boolean(),
  });
  assertProperty(
    'pr-selection-monotone',
    fc.property(fc.array(change), fc.array(change), (some, more) => {
      const fewer = new Set(select(some).tasks.map((task) => task.taskId));
      const all = new Set(
        select([...some, ...more]).tasks.map((task) => task.taskId)
      );
      for (const taskId of fewer) expect(all.has(taskId)).toBe(true);
    })
  );
});

test('the diff names every added, modified and deleted path of the commit range', () => {
  const root = mkdtempSync(join(tmpdir(), 'pr-selection-'));
  const git = (...args: readonly string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
      { cwd: root, encoding: 'utf8' }
    ).trim();
  try {
    git('init', '--quiet');
    mkdirSync(join(root, 'product/a'), { recursive: true });
    writeFileSync(join(root, 'product/a/kept.ts'), '1');
    writeFileSync(join(root, 'product/a/gone.ts'), '1');
    git('add', '.');
    git('commit', '--quiet', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(join(root, 'product/a/kept.ts'), '2');
    rmSync(join(root, 'product/a/gone.ts'));
    writeFileSync(join(root, 'product/a/new name.ts'), '1');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'head');
    expect(
      [...prChanges(`${base}..${git('rev-parse', 'HEAD')}`, root)].sort(
        (a, b) => a.path.localeCompare(b.path)
      )
    ).toEqual([
      { path: 'product/a/gone.ts', deleted: true },
      { path: 'product/a/kept.ts', deleted: false },
      { path: 'product/a/new name.ts', deleted: false },
    ]);
    expect(() => prChanges(`${base}..missing`, root)).toThrow('git diff');
    const head = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', head);
    writeFileSync(join(root, 'staged.ts'), '1');
    git('add', 'staged.ts');
    writeFileSync(join(root, 'untracked.ts'), '1');
    rmSync(join(root, 'product/a/kept.ts'));
    expect(localPrChanges(`${head}~1..${head}`, root)).toEqual([
      { path: 'product/a/kept.ts', deleted: true },
      { path: 'staged.ts', deleted: false },
      { path: 'untracked.ts', deleted: false },
    ]);
    git('update-ref', 'refs/remotes/origin/main', base);
    expect(localPrChanges(`${base}..${head}`, root)).toContainEqual({
      path: 'product/a/new name.ts',
      deleted: false,
    });
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('infrastructure tests run on PR only when product/infra- paths changed', () => {
  const makeDryRun = (changes: readonly Change[]) =>
    projectTurboDryRun(
      [
        JSON.stringify({
          tasks: [
            ...GRAPH.map((task) => ({
              taskId: task.taskId,
              hash: task.taskId,
              command: task.command ?? 'bun run task',
              directory: task.directory,
              dependencies: task.dependencies ?? [],
              inputs: Object.fromEntries(
                (task.inputs ?? []).map((p) => [p, 'h'])
              ),
            })),
            {
              taskId: '@product/infra-server#test',
              hash: '@product/infra-server#test',
              command: 'bun test',
              directory: 'product/infra-server',
              dependencies: [],
              inputs: { 'policy/stateful.rego': 'h' },
            },
          ],
          globalCacheInputs: { files: { 'tsconfig.base.json': 'h' } },
        }),
      ],
      changes.map((c) => c.path)
    );
  const infraChange: Change = {
    path: 'product/infra-server/policy/stateful.rego',
    deleted: false,
  };
  const onInfraChange = selectPrTasks(
    makeDryRun([infraChange]),
    [infraChange],
    {
      packages: new Set([...PACKAGES, 'product/infra-server']),
      costs: COSTS,
    }
  );
  expect(onInfraChange.tasks.map((t) => t.taskId)).toContain(
    '@product/infra-server#test'
  );
  const globalChange: Change = { path: 'package.json', deleted: false };
  const onGlobalChange = selectPrTasks(
    makeDryRun([globalChange]),
    [globalChange],
    {
      packages: new Set([...PACKAGES, 'product/infra-server']),
      costs: COSTS,
    }
  );
  expect(onGlobalChange.deferred).toContainEqual([
    '@product/infra-server#test',
    'validates infrastructure with OpenTofu and Conftest',
  ]);
});

function selectWithExtraTask(
  extraTask: Task,
  extraPkg: string,
  changes: readonly Change[]
) {
  const source = JSON.stringify({
    tasks: [...GRAPH, extraTask].map((task) => ({
      taskId: task.taskId,
      hash: task.taskId,
      command: task.command ?? 'bun run task',
      directory: task.directory,
      dependencies: task.dependencies ?? [],
      inputs: Object.fromEntries(
        (task.inputs ?? []).map((path) => [path, 'h'])
      ),
    })),
    globalCacheInputs: { files: { 'tsconfig.base.json': 'h' } },
  });
  const dryRun = projectTurboDryRun(
    [source],
    changes.map((change) => change.path)
  );
  return selectPrTasks(dryRun, changes, {
    packages: new Set([...PACKAGES, extraPkg]),
    costs: COSTS,
  });
}

test('formal-toolchain tasks wait for Release instead of running on PR', () => {
  const result = selectWithExtraTask(
    {
      taskId: '@platform/db-schema-harness#test',
      directory: 'platform/db-schema-harness',
      inputs: ['tests/a.test.ts'],
    },
    'platform/db-schema-harness',
    [{ path: 'platform/db-schema-harness/tests/a.test.ts', deleted: false }]
  );
  expect(result.deferred).toContainEqual([
    '@platform/db-schema-harness#test',
    'runs formal verification toolchains',
  ]);
  expect(result.tasks.map((t) => t.taskId)).not.toContain(
    '@platform/db-schema-harness#test'
  );
});

test('bundle-budget runs on product, client, bundler plugin, and root changes', () => {
  const task: Task = {
    taskId: '@apps/product#verify:bundle-budget',
    directory: 'apps/product',
    inputs: [
      'src/app.ts',
      '../../product/spaces-client/src/view.ts',
      '../../platform/vite-workspace-resolver-server/src/opening-chunks.ts',
    ],
  };
  for (const path of [
    'product/spaces-client/src/view.ts',
    'apps/product/src/app.ts',
    'platform/vite-workspace-resolver-server/src/opening-chunks.ts',
    'package.json',
  ]) {
    const result = selectWithExtraTask(task, 'apps/product', [
      { path, deleted: false },
    ]);
    expect(
      result.tasks.map((t) => t.taskId),
      path
    ).toContain('@apps/product#verify:bundle-budget');
  }
});

test('describePrSelection emits a visible warning when structural tasks are deferred', () => {
  const selection = select([{ path: 'turbo.json', deleted: false }]);
  const lines = describePrSelection(selection, [
    { path: 'turbo.json', deleted: false },
  ]);
  expect(lines.some((line) => line.startsWith('::warning::'))).toBe(true);
  expect(lines.some((line) => line.includes('nightly stage'))).toBe(true);
});

test('workspace-only lock edits reach owners and dependents without unrelated packages', () => {
  const selection = select([
    { path: 'bun.lock', deleted: false, workspaceOnly: true },
    { path: 'product/a/turbo.json', deleted: false },
  ]);
  expect(selection.everything).toBeNull();
  expect(selection.tasks.map((task) => task.taskId)).toEqual(
    verified('product/a/turbo.json')
  );
  expect(selection.tasks.map((task) => task.taskId)).toContain('@x/b#tc');
  expect(selection.tasks.map((task) => task.taskId)).not.toContain('@x/c#tc');
});
