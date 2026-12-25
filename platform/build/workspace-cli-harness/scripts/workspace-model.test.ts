import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { generateCommitMessage } from './git-sync-commit-message';
import { packageBoundaryViolations } from './package-boundaries';
import { packageNameViolations } from './package-names';
import { impactReport } from './pr-impact-report';
import { readWorkspace } from './src-task-edges';
import { workspaceImportViolations } from './workspace-edges';
import { workspaceLayoutViolations } from './workspace-layout';
import { readWorkspaceModel, workspaceRoot } from './workspace-model';
import { packageEdges } from './workspace-package-import-graph';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

function fixture(globs: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'workspace-layout-'));
  roots.push(root);
  function write(path: string, value: string) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), value);
  }
  write('package.json', JSON.stringify({ workspaces: globs }));
  function add(
    dir: string,
    name: string,
    category: string,
    extra: Record<string, unknown> = {}
  ) {
    write(
      dir + '/package.json',
      JSON.stringify({
        name,
        category,
        language: 'typescript',
        exports: { './*': './src/*.ts' },
        ...extra,
      })
    );
  }
  return { root, add, write };
}

const modern = ['apps/*', 'product/*/*', 'product/games/*/*', 'platform/*/*'];
function nested() {
  const f = fixture(modern);
  f.add('apps/native-swift', '@apps/native-swift', 'client', {
    language: 'swift',
  });
  f.add('product/play/session-harness', '@product/session-harness', 'harness');
  f.add('apps/viewer', '@apps/viewer', 'client');
  f.add('apps/editor', '@apps/editor', 'client');
  f.add('platform/std/time-shared', '@platform/time-shared', 'shared');
  f.add(
    'platform/std/time-shared-swift',
    '@platform/time-shared-swift',
    'isomorphic',
    { language: 'swift' }
  );
  f.add('product/play/session-server', '@product/session-server', 'server');
  f.add('product/game-catalog/menu-shared', '@product/menu-shared', 'shared');
  f.add(
    'product/games/race/track-shared',
    '@product/track-shared',
    'isomorphic',
    { game: 'race' }
  );
  f.add(
    'product/games/race/display-client',
    '@product/display-client',
    'client',
    { game: 'race', dependencies: { '@product/track-shared': 'workspace:*' } }
  );
  f.add('product/games/dice/roll-shared', '@product/roll-shared', 'shared', {
    game: 'dice',
  });
  f.add(
    'platform/build/workspace-cli-harness',
    '@platform/workspace-cli-harness',
    'harness'
  );
  f.write(
    'platform/build/workspace-cli-harness/reorg/registry.json',
    JSON.stringify({
      contexts: [
        { tier: 'platform', id: 'build' },
        { tier: 'platform', id: 'std' },
        { tier: 'product', id: 'play' },
        { tier: 'product', id: 'game-catalog' },
        { tier: 'product', id: 'games' },
        { tier: 'product', id: 'race', game: true },
        { tier: 'product', id: 'dice', game: true },
      ],
    })
  );
  f.write('product/play/specs/session.feature', 'Feature: session');
  return f;
}

function checkLayout(root: string, files: string[] = []) {
  return workspaceLayoutViolations(
    readWorkspaceModel(root),
    files,
    join(root, 'platform/build/workspace-cli-harness')
  );
}

test('discovery uses workspace globs, aliases shared and ignores nonmembers', () => {
  const { root, add } = fixture([...modern, '!product/play/ignored-server']);
  add('product/play/ignored-server', '@product/ignored-server', 'server');
  add('product/play/track-shared', '@product/track-shared', 'shared');
  add('platform/std/time-shared', '@platform/time-shared', 'isomorphic');
  add('apps/viewer', '@apps/viewer', 'client');
  const model = readWorkspaceModel(root);
  expect(model.matchesSource('product/play/ignored-server/src/entry.ts')).toBe(
    false
  );
  expect(model.matchesSource('product/play/track-shared/src/entry.ts')).toBe(
    true
  );
  expect(model.packages.map((pkg) => pkg.tier).sort()).toEqual([
    'apps',
    'platform',
    'product',
  ]);
  expect(model.byName.get('@platform/time-shared')?.layer).toBe('shared');
  expect(model.byName.get('@product/track-shared')?.context).toBe('play');
});

test('nested discovery resolves arbitrary game package stems, references and layers', () => {
  const { root, write } = nested();
  const dir = 'product/games/race/display-client';
  const file = dir + '/src/view.ts';
  write(
    file,
    "import '@product/track-shared/path'; import '../../../../play/session-server/src/session';"
  );
  const model = readWorkspaceModel(root);
  expect(model.modern).toBe(true);
  expect(model.owner(file)).toMatchObject({
    name: '@product/display-client',
    dir,
    tier: 'product',
    context: 'games',
    layer: 'client',
    game: 'race',
    language: 'typescript',
  });
  expect(workspaceRoot(join(root, dir))).toBe(root);
  expect(model.owner('product/play/specs/session.feature')).toBeUndefined();
  expect(model.byName.get('@platform/time-shared-swift')).toMatchObject({
    tier: 'platform',
    context: 'std',
    layer: 'shared',
    language: 'swift',
  });
  expect(model.related('race', 'shared').map((pkg) => pkg.name)).toEqual([
    '@product/track-shared',
  ]);
  expect(checkLayout(root)).toEqual([]);
  expect(packageEdges(root, 'src').get('@product/display-client')).toEqual([
    '@product/session-server',
    '@product/track-shared',
  ]);
  expect(
    readWorkspace(root)
      .find((pkg) => pkg.dir === dir)
      ?.imported.has('@product/track-shared')
  ).toBe(true);
});

test('PR impact reports nested owners and consumers by declared name', async () => {
  const { root, write } = nested();
  const source = 'product/games/race/track-shared/src/path.ts';
  const testFile = 'product/games/race/track-shared/tests/path.test.ts';
  write(source, 'export const path = 1;');
  write(testFile, "import '../src/path';");
  write(
    'product/games/race/display-client/src/view.ts',
    "import '@product/track-shared/path';"
  );
  const report = await impactReport(
    [source, 'apps/native-swift/main.swift'],
    root
  );
  expect(report.packages).toEqual([
    {
      owner: '@product/track-shared',
      check: 'mise run check -- @product/track-shared',
      testCount: 1,
      tests: [testFile],
    },
  ]);
  expect(report.consumers).toEqual(['@product/display-client']);
});

test.each([
  ['product/play/item-client', '@platform/item-client', 'client', 'typescript'],
  [
    'platform/std/time-shared',
    '@platform/duration-shared',
    'shared',
    'typescript',
  ],
  ['product/flat-shared', '@product/flat-shared', 'shared', 'typescript'],
  ['product/games/race-shared', '@product/race-shared', 'shared', 'typescript'],
  [
    'platform/std/deep/item-client',
    '@platform/item-client',
    'client',
    'typescript',
  ],
  ['apps/extra/stack', '@apps/stack', 'harness', 'typescript'],
  ['apps/stack-ts', '@apps/stack-ts', 'harness', 'typescript'],
  ['apps/viewer', '@apps/viewer', 'client', 'swift'],
  [
    'product/play/item-client-ts',
    '@product/item-client-ts',
    'client',
    'typescript',
  ],
  ['product/play/item-client', '@product/item-client', 'server', 'typescript'],
  ['platform/std/time-shared', '@platform/time-shared', 'shared', 'swift'],
  [
    'platform/std/time-shared-swift',
    '@platform/time-shared-swift',
    'shared',
    'typescript',
  ],
  [
    'product/games/dice/item-harness',
    '@product/item-harness',
    'harness',
    'typescript',
  ],
])(
  'rejects invalid placement or naming for %s %s %s %s',
  (dir, name, category, language) => {
    expect(
      packageNameViolations([{ dir, name, category, language, game: 'race' }])
        .length
    ).toBeGreaterThan(0);
  }
);

test('game folders require a matching declaration even without a game prefix', () => {
  const { root, add } = nested();
  add('product/games/race/other-shared', '@product/other-shared', 'shared');
  expect(checkLayout(root).join()).toContain('game must be race');
});

test('unregistered contexts, wrong tiers, non-game entries and misplaced manifests fail', () => {
  const { root, write } = nested();
  write('product/std/specs/x.feature', '');
  write('product/race/specs/x.feature', '');
  write('product/games/play/info.txt', '');
  write('platform/host/specs/x.feature', '');
  write('product/games/misc/info.txt', '');
  write('product/games/loose.txt', '');
  const errors = checkLayout(root, ['product/wrong/package.json']).join('\n');
  for (const path of [
    'product/std',
    'product/race',
    'product/games/play',
    'platform/host',
    'product/games/misc',
    'product/games/loose.txt',
    'product/wrong/package.json',
  ])
    expect(errors).toContain(path);
});

test('tier and game constraints cover imports, dynamic loads and undeclared edges', () => {
  const { root } = nested();
  const model = readWorkspaceModel(root);
  const issues = (from: string, to: string) =>
    workspaceImportViolations(
      present(model.byName.get(from), 'source'),
      [{ path: 'tests/check.ts', text: "import('" + to + "/index')" }],
      model
    );
  expect(issues('@apps/viewer', '@product/display-client')).toEqual([]);
  expect(issues('@product/display-client', '@product/track-shared')).toEqual(
    []
  );
  expect(issues('@product/display-client', '@platform/time-shared')).toEqual(
    []
  );
  expect(
    issues('@platform/time-shared', '@platform/time-shared-swift')
  ).toEqual([]);
  expect(issues('@apps/editor', '@apps/viewer')).toEqual([]);
  for (const from of ['@product/track-shared', '@platform/time-shared'])
    expect(issues(from, '@apps/viewer')).toHaveLength(1);
  expect(issues('@platform/time-shared', '@product/track-shared')).toHaveLength(
    1
  );
  expect(
    issues('@product/display-client', '@product/roll-shared')
  ).toHaveLength(1);
  expect(
    issues('@product/display-client', '@product/menu-shared')
  ).toHaveLength(1);
});

test('manifest layers take precedence over misleading names and retain the type-only RPC exception', () => {
  const { root, add } = nested();
  add('product/play/wrong-shared', '@product/wrong-shared', 'server');
  const scan = (text: string) =>
    packageBoundaryViolations(join(root, 'product/games/race/display-client'), [
      { path: 'src/view.ts', text },
    ]);
  expect(scan("import type { X } from '@product/wrong-shared/x'")).toEqual([]);
  expect(scan("import '@product/wrong-shared/x'").join()).toContain(
    'client source imports server'
  );
  add('product/games/race/bad-harness', '@product/bad-harness', 'harness', {
    game: 'race',
    devDependencies: { '@product/menu-shared': 'workspace:*' },
  });
  expect(
    packageBoundaryViolations(
      join(root, 'product/games/race/bad-harness'),
      []
    ).join()
  ).toContain('game-catalog');
});

test.each([
  ['product/games/race/specs/move.qnt', 'spec(race)'],
  ['platform/room/specs/room.yaml', 'spec(room)'],
  ['product/play/specs/play.feature', 'spec(play)'],
  ['product/games/race/race-client/src/view.ts', 'chore(race)'],
  ['product/play/session-client/src/view.ts', 'chore(play)'],
])('classifies changed path %s', (path, heading) => {
  expect(generateCommitMessage([path])).toStartWith(heading);
});

test('flat discovery uses workspace globs, aliases shared and ignores nonmembers', () => {
  const { root, add } = fixture([
    'apps/*',
    'libs/*',
    'pkgs/*',
    '!libs/ignored',
  ]);
  add('libs/ignored', '@libs/ignored', 'server');
  add('libs/track-shared-ts', '@libs/track-shared-ts', 'shared', {
    game: 'race',
  });
  add('pkgs/time-shared-ts', '@pkgs/time-shared-ts', 'isomorphic');
  add('apps/viewer-ts', '@apps/viewer-ts', 'client');
  const model = readWorkspaceModel(root);
  expect(model.modern).toBe(false);
  expect(model.matchesSource('libs/ignored/src/entry.ts')).toBe(false);
  expect(model.matchesSource('libs/track-shared-ts/src/entry.ts')).toBe(true);
  expect(model.packages.map((pkg) => pkg.tier)).toEqual([
    'apps',
    'product',
    'platform',
  ]);
  expect(model.packages.every((pkg) => pkg.context === undefined)).toBe(true);
  expect(model.byName.get('@pkgs/time-shared-ts')?.layer).toBe('shared');
  expect(model.related('race', 'shared').map((pkg) => pkg.dir)).toEqual([
    'libs/track-shared-ts',
  ]);
  expect(workspaceLayoutViolations(model)).toEqual([]);
});
