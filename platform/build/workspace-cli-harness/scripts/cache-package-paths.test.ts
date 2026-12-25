import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { arrayOf, isRecord, isString, parseJson } from './json-narrow';
import { readTurboTasks } from './turbo-config';
import { repositoryWorkspace } from './workspace-model';

const ROOT = join(import.meta.dir, '../../..');
const model = repositoryWorkspace();
const manifestsInTree = model.packages.map((pkg) => pkg.dir + '/package.json');

function cacheOwner(input: string) {
  const relative = input.replace(/^!?\$TURBO_ROOT\$\//, '');
  const segments = relative.split('/');
  for (const pattern of model.globs.toReversed()) {
    const depth = pattern.split('/').length;
    if (segments.length <= depth) continue;
    const prefix = segments.slice(0, depth).join('/');
    if (new Bun.Glob(pattern).match(prefix)) {
      if (/[*?{]/.test(prefix) || prefix.endsWith('/specs')) return undefined;
      return prefix;
    }
  }
  return undefined;
}

function tasksOf(path: string): Record<string, unknown> {
  const tasks = parseJson(
    readFileSync(join(ROOT, path), 'utf8'),
    isRecord,
    path
  )['tasks'];
  return isRecord(tasks) ? tasks : {};
}

const isStringList = arrayOf(isString);

function inputsOf(definition: unknown): readonly string[] {
  if (!isRecord(definition)) return [];
  const inputs = definition['inputs'];
  if (inputs === undefined) return [];
  if (!isStringList(inputs)) {
    throw new TypeError('turbo.json inputs must be a list of strings');
  }
  return inputs;
}

// regression: game-lesson-story-cache-input
test('editing the catalog walkthrough rebuilds the hosted Storybook', () => {
  const story =
    'libs/game-menu-client-ts/src/game-home-how-to-play.stories.tsx';
  const build =
    readTurboTasks(ROOT)['@pkgs/ui-root-harness-ts#storybook:build'];
  const files = (build?.inputs ?? []).map(
    (pattern) => new Bun.Glob(pattern.replace('$TURBO_ROOT$/', ''))
  );
  for (const file of [
    story,
    'libs/games-client-ts/src/game-menu-preview.example.tsx',
    'pkgs/chess-board-root-client-ts/src/chess-board/space-preview.example.tsx',
  ])
    expect(
      files.some((pattern) => pattern.match(file)),
      file
    ).toBe(true);
});

test('the Storybook build cache includes every client story, example and fixture', () => {
  const build =
    readTurboTasks(ROOT)['@pkgs/ui-root-harness-ts#storybook:build'];
  const inputs = (build?.inputs ?? [])
    .filter((input) => input.startsWith('$TURBO_ROOT$/'))
    .map((input) => new Bun.Glob(input.replace('$TURBO_ROOT$/', '')));
  const missing: string[] = [];
  const patterns = model.packages
    .filter(
      (pkg) =>
        pkg.layer === 'client' &&
        pkg.tier !== 'apps' &&
        pkg.language === 'typescript'
    )
    .flatMap((pkg) => [
      pkg.dir + '/src/**/*.{stories,example}.tsx',
      pkg.dir + '/storybook/fixtures/**',
    ]);
  for (const pattern of patterns)
    for (const file of new Bun.Glob(pattern).scanSync({ cwd: ROOT }))
      if (!inputs.some((input) => input.match(file))) missing.push(file);
  expect(missing).toEqual([]);
});

function inputsWithoutOwner(path: string): string[] {
  return Object.entries(tasksOf(path)).flatMap(([task, definition]) =>
    inputsOf(definition).flatMap((input) => {
      const owner = cacheOwner(input);
      return owner && !existsSync(join(ROOT, owner, 'package.json'))
        ? [`${path}: ${task}: ${input}`]
        : [];
    })
  );
}

// regression: flattened-checker-cache-dependencies
test('cache inputs reference existing package owners after package splits', () => {
  const paths = [
    'turbo.json',
    ...model.packages
      .map((pkg) => pkg.dir + '/turbo.json')
      .filter((path) => existsSync(join(ROOT, path))),
  ];
  expect(paths.flatMap(inputsWithoutOwner)).toEqual([]);
});

const GAME_MANIFEST_TASKS: readonly string[] = [
  '@apps/product-client-ts#test',
  '@libs/games-harness-ts#test',
  '@libs/games-harness-ts#test:contract',
  '@libs/games-harness-ts#test:contract:0',
  '@libs/games-harness-ts#test:contract:1',
  '@libs/games-harness-ts#test:contract:2',
  '@libs/games-harness-ts#test:contract:3',
  '@libs/games-harness-ts#test:contract:4',
];

test('tests that scan manifests for game markers list every marked manifest and no others', () => {
  const marked = manifestsInTree
    .filter((path) =>
      /"(game|gameRegistry)"/.test(readFileSync(join(ROOT, path), 'utf8'))
    )
    .sort();
  expect(marked.length).toBeGreaterThan(0);
  const tasks = readTurboTasks(ROOT);
  for (const task of GAME_MANIFEST_TASKS) {
    const manifests = (tasks[task]?.inputs ?? [])
      .filter((input) => input.endsWith('/package.json'))
      .map((input) => input.replace('$TURBO_ROOT$/', ''));
    const covered = new Set(
      manifests.flatMap((pattern) =>
        manifestsInTree.filter((path) => new Bun.Glob(pattern).match(path))
      )
    );
    expect(
      marked.filter((path) => !covered.has(path)),
      `${task} leaves a game manifest out`
    ).toEqual([]);
    expect(
      [...covered].filter((path) => !marked.includes(path)),
      `${task} lists a manifest with no game marker`
    ).toEqual([]);
  }
});

function relativeImportsOf(file: string): string[] {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const found: string[] = [];
  for (const [, specifier] of source.matchAll(
    /(?:from|import\()\s*['"](\.[^'"]*)['"]/g
  )) {
    const base = join(file, '..', present(specifier, 'specifier'));
    const resolved = [base, `${base}.ts`, `${base}.tsx`].find(
      (path) => path.endsWith('.ts') && existsSync(join(ROOT, path))
    );
    if (resolved !== undefined) found.push(resolved);
  }
  return found;
}

function relativeImportClosure(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  for (const file of queue) {
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...relativeImportsOf(file));
  }
  return seen;
}

test('every script lint-package.ts reaches is a lint input', () => {
  const inputs = inputsOf(tasksOf('turbo.json')['lint']).map((input) =>
    input.replace('$TURBO_ROOT$/', '')
  );
  const missing = [
    ...relativeImportClosure('libs/tools-harness-ts/scripts/lint-package.ts'),
  ].filter((file) => !inputs.some((input) => new Bun.Glob(input).match(file)));
  expect(missing).toEqual([]);
});
