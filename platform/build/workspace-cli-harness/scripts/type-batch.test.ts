import { afterAll, describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { jsonField, jsonRecordField } from './json-fields';
import { keepTogether } from './pr-shard-balance';
import { partitionPrTasks } from './turbo-ci-plan';
import type { DryRunTask } from './turbo-dry-run-projection';
import { checkTypeProgram } from './type-batch';
import {
  configureTypeBatch,
  readTypeBatch,
  sharedTypeChecks,
  sharesTypeOptions,
  TYPE_BATCH_ENV,
  TYPE_BATCH_TASK,
} from './type-batch-plan';
import { typePrograms } from './type-batch-programs';
import { readWorkspaceModel } from './workspace-model';

const fromFixture = (path: string) =>
  posix.relative('platform/db/fixture', path);
const RESET = fromFixture('platform/std/ts-reset-shared/src/ts-reset.ts');
const STYLES = fromFixture('platform/db/theme-client/src/styles.d.ts');
const COMMAND =
  'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';

const root = mkdtempSync(join(tmpdir(), 'type-batch-'));

function write(path: string, content: unknown): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    typeof content === 'string' ? content : JSON.stringify(content)
  );
}

type Fixture = {
  readonly uses?: readonly string[];
  readonly lists?: readonly string[];
  readonly options?: Readonly<Record<string, unknown>>;
  readonly command?: string;
  readonly source: string;
};

function writePackage(name: string, fixture: Fixture): string {
  const directory = `platform/db/${name}`;
  write(`${directory}/package.json`, {
    name: `@platform/${name}`,
    scripts: { tc: fixture.command ?? COMMAND },
    exports: { './*': './src/*.ts' },
    dependencies: Object.fromEntries(
      (fixture.uses ?? []).map((used) => [`@platform/${used}`, 'workspace:*'])
    ),
  });
  write(`${directory}/tsconfig.tc.json`, {
    extends: fromFixture('tsconfig.base.json'),
    compilerOptions: fixture.options ?? {},
    include: [...(fixture.lists ?? [RESET]), './src/**/*.ts'],
  });
  write(`${directory}/src/main.ts`, fixture.source);
  mkdirSync(join(root, 'node_modules/@platform'), { recursive: true });
  symlinkSync(
    join(root, directory),
    join(root, 'node_modules/@platform', name)
  );
  return directory;
}

write('package.json', { workspaces: ['platform/*/*'] });
write('tsconfig.base.json', {
  compilerOptions: {
    strict: true,
    target: 'ESNext',
    module: 'ESNext',
    moduleResolution: 'bundler',
    lib: ['ESNext'],
    types: [],
    jsx: 'preserve',
    noUncheckedSideEffectImports: true,
  },
});
write(
  'platform/std/ts-reset-shared/src/ts-reset.ts',
  'export {};\ndeclare global { interface JSON { parse(text: string): unknown } }\n'
);
write('platform/db/theme-client/src/styles.d.ts', "declare module '*.css';\n");

const CARD_SOURCE = "import './card.css';\nexport const width: number = 2;\n";
const packages = {
  card: writePackage('card-client', {
    lists: [RESET, STYLES],
    source: CARD_SOURCE,
  }),
  page: writePackage('page-client', {
    uses: ['card-client'],
    lists: [RESET, STYLES],
    source:
      "import { width } from '@platform/card-client/main';\nexport const page = width.toFixed(1);\n",
  }),
  report: writePackage('report-shared', {
    uses: ['card-client'],
    source:
      "import { width } from '@platform/card-client/main';\nexport const report = width.toFixed(1);\n",
  }),
  total: writePackage('total-shared', {
    source: 'export const total: number = 1;\n',
  }),
  bare: writePackage('bare-shared', {
    lists: [],
    source: "export const count: number = JSON.parse('1');\n",
  }),
  strange: writePackage('strange-shared', {
    options: { strict: false },
    source: 'export {};\n',
  }),
  scripted: writePackage('scripted-shared', {
    command: 'tsc -p tsconfig.json',
    source: 'export {};\n',
  }),
};

afterAll(() => removeTree(root));

const check = (directory: string, hash = 'abc') => ({
  taskId: `@platform/${directory.split('/').at(-1)}#tc`,
  hash,
  hit: false,
  dependencies: [],
});
const edit = (directory: string) => ({
  path: `${directory}/src/main.ts`,
  deleted: false,
});
const compile = (program: ReturnType<typeof typePrograms>[number]) =>
  checkTypeProgram(program, mkdtempSync(join(root, 'program-')), {
    root,
    keepState: false,
  });

describe('which type checks run together', () => {
  test('only packages with the shared command and compiler options qualify', () => {
    const shares = sharesTypeOptions(root);
    expect(shares(packages.page)).toBe(true);
    expect(shares(packages.strange)).toBe(false);
    expect(shares(packages.scripted)).toBe(false);
    expect(shares('platform/db/missing-shared')).toBe(false);
    expect(shares('../outside')).toBe(false);
  });

  test('a package the change edits keeps its own type check', () => {
    const tasks = Object.values(packages).map((name) => check(name));
    const together = sharedTypeChecks(tasks, [edit(packages.card)], root);
    expect(together.map((task) => task.taskId)).toEqual(
      [packages.page, packages.report, packages.total, packages.bare].map(
        (name) => check(name).taskId
      )
    );
  });

  test('one remaining package has nothing to share', () => {
    const tasks = [check(packages.page), check(packages.card)];
    expect(sharedTypeChecks(tasks, [edit(packages.card)], root)).toEqual([]);
    expect(sharedTypeChecks(tasks, undefined, root)).toEqual([]);
    expect(configureTypeBatch([], [], {})).toEqual([]);
  });

  test('the assignment carries every package and its content hash', () => {
    const env: NodeJS.ProcessEnv = {};
    const tasks = [check(packages.page, 'one'), check(packages.report, 'two')];
    const model = readWorkspaceModel(root);
    const assignment = configureTypeBatch(
      tasks,
      [edit(packages.card)],
      env,
      model
    );
    expect(assignment).toEqual([TYPE_BATCH_TASK]);
    expect(env[TYPE_BATCH_ENV]).toContain('"hashes":["one","two"]');
    expect(readTypeBatch(env, model)).toEqual({
      packages: [packages.page, packages.report],
      edited: [packages.card],
    });
  });

  test('Turbo hashes the assignment and the scripts that run it', () => {
    const config: unknown = JSON.parse(
      readFileSync(join(import.meta.dirname, '../turbo.json'), 'utf8')
    );
    const name = TYPE_BATCH_TASK.slice(TYPE_BATCH_TASK.indexOf('#') + 1);
    const task = jsonRecordField(config, 'tasks')?.[name];
    expect(jsonField(task, 'env')).toEqual([TYPE_BATCH_ENV]);
    for (const script of ['', '-plan', '-programs'])
      expect(jsonField(task, 'inputs')).toContain(
        `scripts/type-batch${script}.ts`
      );
  });
});

test('invalid type batch assignments are rejected', () => {
  for (const invalid of [
    undefined,
    '{}',
    '{"packages":[],"hashes":[],"edited":[]}',
    '{"packages":["platform/db/a"],"hashes":[],"edited":[]}',
    '{"packages":["../a"],"hashes":["one"],"edited":[]}',
  ])
    expect(() => readTypeBatch({ [TYPE_BATCH_ENV]: invalid })).toThrow(
      'Invalid type batch assignment'
    );
});

describe('global declarations stay visible only where a package lists them', () => {
  test('a dependent that does not list a declaration is checked without it', async () => {
    const programs = typePrograms(
      [packages.page, packages.report],
      [packages.card],
      root
    );
    expect(programs.map((program) => program.packages)).toEqual([
      [packages.page],
      [packages.report],
    ]);
    const merged = {
      packages: programs.flatMap((program) => program.packages),
      files: programs.flatMap((program) => program.files),
    };
    expect(await Promise.all(programs.map(compile))).toEqual([true, false]);
    expect(await compile(merged)).toBe(true);
  });

  test('declarations of unedited or unrelated packages do not split a program', () => {
    const names = [packages.page, packages.report, packages.total];
    expect(typePrograms(names, [], root)).toHaveLength(1);
    expect(typePrograms(names, [packages.total], root)).toHaveLength(1);
    const [listed, unlisted] = typePrograms(names, [packages.card], root);
    expect(listed?.packages).toEqual([packages.page, packages.total]);
    expect(unlisted?.packages).toEqual([packages.report]);
  });

  test('packages without the shared type reset are checked without it', async () => {
    const programs = typePrograms([packages.bare, packages.total], [], root);
    expect(programs.map((program) => program.packages)).toEqual([
      [packages.total],
      [packages.bare],
    ]);
    expect(await Promise.all(programs.map(compile))).toEqual([true, true]);
  });

  test('a changed type fails every program that uses it', async () => {
    const [program] = typePrograms([packages.page, packages.total], [], root);
    if (program === undefined) throw new Error('Expected one program');
    write(`${packages.card}/src/main.ts`, "export const width = 'wide';\n");
    const passed = await compile(program);
    write(`${packages.card}/src/main.ts`, CARD_SOURCE);
    expect(passed).toBe(false);
    expect(await compile(program)).toBe(true);
  });
});

describe('runner assignment', () => {
  const directories = [packages.page, packages.report, packages.total];
  const tasks = [
    ...['alpha', 'beta', 'gamma'].map((name) => `@product/${name}-client#tc`),
    ...directories.map(
      (_, index) => `@product/delta-${String(index)}-shared#lint`
    ),
    '@product/alpha-client#test',
  ].map((taskId): DryRunTask => ({ taskId, hash: taskId, command: 'bun run' }));
  const isTypeCheck = (task: { readonly taskId: string }) =>
    task.taskId.endsWith('#tc');
  const together = tasks.filter(isTypeCheck);
  const assign = (input: readonly DryRunTask[], total: number) =>
    Array.from({ length: total }, (_, index) =>
      keepTogether(input, together, {}, (rest, costs) =>
        partitionPrTasks(rest, { index: index + 1, total }, costs)
      )
    );

  test('shared type checks land on one runner and every task runs once', () => {
    for (const total of [2, 4]) {
      const shards = assign(tasks, total);
      const holding = shards.filter((shard) => shard.some(isTypeCheck));
      expect(holding).toHaveLength(1);
      expect(
        shards
          .flat()
          .map((task) => task.taskId)
          .sort()
      ).toEqual(tasks.map((task) => task.taskId).sort());
      expect(assign(tasks.toReversed(), total)).toEqual(shards);
    }
  });
});

test('a workspace-wide type batch reserves a slow suite slot on a twelve-runner plan', () => {
  const task = (taskId: string): DryRunTask => ({
    taskId,
    hash: taskId,
    command: 'bun run',
  });
  const checks = Array.from({ length: 429 }, (_, i) =>
    task(`@product/pkg-${String(i)}-shared#tc`)
  );
  const suites = Array.from({ length: 12 }, (_, i) =>
    task(`@product/suite-${String(i)}-harness#test`)
  );
  const input = [...checks, ...suites];
  const costs = Object.fromEntries(suites.map((t) => [t.taskId, 80]));
  const shards = Array.from({ length: 12 }, (_, i) =>
    keepTogether(input, checks, costs, (rest, weighted) =>
      partitionPrTasks(rest, { index: i + 1, total: 12 }, weighted)
    )
  );
  const batch = shards.find((shard) =>
    shard.some((t) => t.taskId.endsWith('#tc'))
  );
  expect(batch).toHaveLength(checks.length);
  expect(
    shards
      .flat()
      .map((t) => t.taskId)
      .sort()
  ).toEqual(input.map((t) => t.taskId).sort());
});
