import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import {
  buildRepoReferenceIndex,
  refactorUnusedExportsInText,
  runUnusedExportsRefactor,
} from './refactor-unused-exports';

test('unexports locally referenced declarations and deletes dead pure declarations', () => {
  const file = 'libs/demo-shared-ts/src/math.ts';
  const text = [
    '// @io-wall-ok clock',
    'export const usedLocally = 42;',
    'export const deadPure = [1, 2, 3] as const;',
    'export type DeadType = { readonly value: number };',
    'export interface DeadIface { readonly id: string }',
    'export function deadFn(x: number): number { return x + usedLocally; }',
    'export function keepFn(): number { return usedLocally; }',
    '',
  ].join('\n');
  const index = buildRepoReferenceIndex([{ path: file, text }]);
  const first = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['usedLocally', 'deadPure', 'DeadType', 'DeadIface', 'deadFn'],
    index,
  });
  expect(first.changed).toBe(true);
  expect(first.unexported).toEqual(['usedLocally']);
  expect(first.deleted).toEqual([
    'deadPure',
    'DeadType',
    'DeadIface',
    'deadFn',
  ]);
  expect(first.text).toContain('// @io-wall-ok clock');
  expect(first.text).toContain('const usedLocally = 42;');
  expect(first.text).toContain('export function keepFn()');
  expect(first.text).not.toContain('deadPure');
  expect(first.text).not.toContain('DeadType');
  expect(first.text).not.toContain('DeadIface');
  expect(first.text).not.toContain('deadFn');
  const second = refactorUnusedExportsInText({
    file,
    text: first.text,
    unusedNames: ['usedLocally', 'deadPure', 'DeadType', 'DeadIface', 'deadFn'],
    index,
  });
  expect(second.changed).toBe(false);
  expect(second.text).toBe(first.text);
});

test('skips side-effectful unreferenced const initializers instead of deleting calls or causing TS6133', () => {
  const file = 'libs/demo-shared-ts/src/init.ts';
  const text = 'export const registered = registerThing();\n';
  const index = buildRepoReferenceIndex([{ path: file, text }]);
  const result = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['registered'],
    index,
  });
  expect(result.changed).toBe(false);
  expect(result.skipped).toEqual(['registered']);
  expect(result.text).toBe(text);
});

test('splits multi-declarator variable statements and prunes named re-exports', () => {
  const file = 'libs/demo-shared-ts/src/barrel.ts';
  const text = [
    'export const a = 1, b = 2;',
    "export { alpha, beta } from './items';",
    "export { onlyUnused } from './gone';",
    '',
  ].join('\n');
  const index = buildRepoReferenceIndex([{ path: file, text }]);
  const result = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['a', 'alpha', 'onlyUnused'],
    index,
  });
  expect(result.changed).toBe(true);
  expect(result.deleted).toEqual(['a', 'alpha', 'onlyUnused']);
  expect(result.text).toBe(
    "export const b = 2;\nexport { beta } from './items';\n"
  );
});

test('protects exports referenced by another file such as a story or step file', () => {
  const file = 'libs/demo-shared-ts/src/widget.ts';
  const text = 'export const helper = 1;\nexport const ns = 2;\n';
  const story = {
    path: 'libs/demo-shared-ts/src/widget.stories.tsx',
    text: "import { helper } from './widget';\nexport const s = helper;\n",
  };
  const namedIndex = buildRepoReferenceIndex([{ path: file, text }, story]);
  const namedRes = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['helper', 'ns'],
    index: namedIndex,
  });
  expect(namedRes.skipped).toEqual(['helper']);
  expect(namedRes.deleted).toEqual(['ns']);
  expect(namedRes.text).toBe('export const helper = 1;\n');

  const nsStory = {
    path: 'libs/demo-shared-ts/src/widget.steps.ts',
    text: "import * as widget from '@libs/demo-shared-ts/widget';\nexport const s = widget.ns;\n",
  };
  const nsIndex = buildRepoReferenceIndex(
    [{ path: file, text }, nsStory],
    new Map([
      [
        '@libs/demo-shared-ts',
        {
          dir: 'libs/demo-shared-ts',
          entries: new Map([['./*', ['./src/*.ts']]]),
        },
      ],
    ])
  );
  const nsRes = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['helper', 'ns'],
    index: nsIndex,
  });
  expect(nsRes.changed).toBe(false);
  expect(nsRes.skipped).toEqual(['helper', 'ns']);
});

test('resolves package.json exports mapping outside src/ to protect consumers', () => {
  const file = 'pkgs/demo-client-ts/tests/example-host.tsx';
  const text = 'export const ExampleHost = 1;\nexport const deadItem = 2;\n';
  const consumer = {
    path: 'pkgs/ui-root-harness-ts/storybook/preview.tsx',
    text: "import { ExampleHost } from '@pkgs/demo-client-ts/testing/examples';\nexport const p = ExampleHost;\n",
  };
  const exportsMap = new Map([
    [
      '@pkgs/demo-client-ts',
      {
        dir: 'pkgs/demo-client-ts',
        entries: new Map<string, readonly string[]>([
          ['./testing/examples', ['./tests/example-host.tsx']],
        ]),
      },
    ],
  ]);
  const index = buildRepoReferenceIndex(
    [{ path: file, text }, consumer],
    exportsMap
  );
  const res = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['ExampleHost', 'deadItem'],
    index,
  });
  expect(res.skipped).toEqual(['ExampleHost']);
  expect(res.deleted).toEqual(['deadItem']);
  expect(res.text).toBe('export const ExampleHost = 1;\n');
});

test('cascades pruning to newly dead locals and unused imports while keeping live and side-effect imports', () => {
  const file = 'libs/demo-shared-ts/src/cascade.ts';
  const text = [
    "import './setup';",
    "import type { DeadType, LiveType } from './types';",
    "import { deadUtil, liveUtil } from './utils';",
    'const deadSet = new Set([1, 2]);',
    'function deadHelper(x: DeadType): number { return deadUtil(x) + deadSet.size; }',
    'export function deadExport(x: DeadType): number { return deadHelper(x); }',
    'export function liveExport(y: LiveType): number { return liveUtil(y); }',
    '',
  ].join('\n');
  const index = buildRepoReferenceIndex([{ path: file, text }]);
  const first = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['deadExport'],
    index,
  });
  expect(first.changed).toBe(true);
  expect(first.text).toContain("import './setup';");
  expect(first.text).toContain("import type { LiveType } from './types';");
  expect(first.text).toContain("import { liveUtil } from './utils';");
  expect(first.text).toContain('export function liveExport');
  expect(first.text).not.toContain('deadHelper');
  expect(first.text).not.toContain('deadSet');
  expect(first.text).not.toContain('deadUtil');
  expect(first.text).not.toContain('DeadType');
  const second = refactorUnusedExportsInText({
    file,
    text: first.text,
    unusedNames: ['deadExport'],
    index,
  });
  expect(second.changed).toBe(false);
});

test('aborts when pruning would leave a non-pure dead local or empty the module', () => {
  const nonPureFile = 'libs/demo-shared-ts/src/non-pure.ts';
  const nonPureText = [
    'const tracker = initTracker();',
    'export function deadExport(): number { return tracker; }',
    'export const keep = 1;',
    '',
  ].join('\n');
  const nonPureIdx = buildRepoReferenceIndex([
    { path: nonPureFile, text: nonPureText },
  ]);
  const nonPureRes = refactorUnusedExportsInText({
    file: nonPureFile,
    text: nonPureText,
    unusedNames: ['deadExport'],
    index: nonPureIdx,
  });
  expect(nonPureRes.changed).toBe(false);
  expect(nonPureRes.text).toBe(nonPureText);

  const allDeadFile = 'libs/demo-shared-ts/src/all-dead.ts';
  const allDeadText = 'export function onlyExport(): number { return 1; }\n';
  const allDeadIdx = buildRepoReferenceIndex([
    { path: allDeadFile, text: allDeadText },
  ]);
  const allDeadRes = refactorUnusedExportsInText({
    file: allDeadFile,
    text: allDeadText,
    unusedNames: ['onlyExport'],
    index: allDeadIdx,
  });
  expect(allDeadRes.changed).toBe(false);
  expect(allDeadRes.text).toBe(allDeadText);
});

test('protects exports referenced inside codegen template/string imports', () => {
  const file = 'pkgs/demo-server-ts/src/bun-test.ts';
  const text =
    'export function runQuintModel(): void {}\nexport const deadItem = 1;\n';
  const stub = {
    path: 'pkgs/demo-shared-ts/src/stubs.ts',
    text: 'export const make = (b: string) => `import { runQuintModel } from ${JSON.stringify(b)};`;\n',
  };
  const index = buildRepoReferenceIndex([{ path: file, text }, stub]);
  const res = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['runQuintModel', 'deadItem'],
    index,
  });
  expect(res.skipped).toEqual(['runQuintModel']);
  expect(res.deleted).toEqual(['deadItem']);
  expect(res.text).toContain('export function runQuintModel()');
});

test('protects Durable Object class names declared in wrangler.toml', () => {
  const file = 'apps/demo-ts/src/worker.ts';
  const text =
    "export { PubSubHub } from './hub';\nexport { DeadDo } from './dead';\n";
  const wrangler = {
    path: 'apps/demo-ts/wrangler.toml',
    text: '[[durable_objects.bindings]]\nname = "PUBSUB_HUB"\nclass_name = "PubSubHub"\n',
  };
  const index = buildRepoReferenceIndex([{ path: file, text }, wrangler]);
  const res = refactorUnusedExportsInText({
    file,
    text,
    unusedNames: ['PubSubHub', 'DeadDo'],
    index,
  });
  expect(res.skipped).toEqual(['PubSubHub']);
  expect(res.deleted).toEqual(['DeadDo']);
  expect(res.text).toBe("export { PubSubHub } from './hub';\n");
});

test('skips generated files and macro surfaces in runUnusedExportsRefactor', () => {
  const root = mkdtempSync(join(tmpdir(), 'refactor-skip-'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ workspaces: ['pkgs/*'] })
  );
  try {
    mkdirSync(join(root, 'pkgs/demo-shared-ts/src/generated'), {
      recursive: true,
    });
    const genFile = 'pkgs/demo-shared-ts/src/sounds.generated.ts';
    const genDirFile = 'pkgs/demo-shared-ts/src/generated/out.ts';
    const macroFile = 'pkgs/demo-shared-ts/src/macro.ts';
    const normalFile = 'pkgs/demo-shared-ts/src/normal.ts';
    writeFileSync(
      join(root, genFile),
      'export const a = 1;\nexport const b = 2;\n'
    );
    writeFileSync(
      join(root, genDirFile),
      'export const a = 1;\nexport const b = 2;\n'
    );
    writeFileSync(
      join(root, macroFile),
      'export const a = 1;\nexport const b = 2;\n'
    );
    writeFileSync(
      join(root, normalFile),
      'export const a = 1;\nexport const b = 2;\n'
    );
    writeFileSync(join(root, 'pkgs/demo-shared-ts/package.json'), '{}');
    execFileSync('git', ['init', '-q'], { cwd: root });
    const reportPath = join(root, 'unused.json');
    writeFileSync(
      reportPath,
      JSON.stringify({
        issues: [genFile, genDirFile, macroFile, normalFile].map((file) => ({
          file,
          exports: [{ name: 'a' }],
          types: [],
        })),
      })
    );
    const res = runUnusedExportsRefactor({ root, reportPath, mode: 'write' });
    expect(res.filesChanged).toBe(1);
    expect(readFileSync(join(root, genFile), 'utf8')).toContain(
      'export const a = 1;'
    );
    expect(readFileSync(join(root, genDirFile), 'utf8')).toContain(
      'export const a = 1;'
    );
    expect(readFileSync(join(root, macroFile), 'utf8')).toContain(
      'export const a = 1;'
    );
    expect(readFileSync(join(root, normalFile), 'utf8')).toBe(
      'export const b = 2;\n'
    );
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
