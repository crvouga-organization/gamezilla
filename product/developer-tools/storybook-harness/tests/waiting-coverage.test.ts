import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import { isComponentPackage } from '@product/ui-quality-shared/component-packages';
import {
  componentModule,
  resolveComponentImport,
} from '../scripts/storybook-source';

const ROOT = slashPath(findWorkspaceRoot(import.meta.dirname));
const DRAWS_A_WAIT = /<(?:LoadingState|Spinner)\b/;
const WAITING_EXPORT =
  /^export const \w*(?:Loading|Downloading|Reading|Pending|Waiting|Opening|Saving|Sending|Creating|Uploading|Checking|Connecting|Searching|Signing|Working)/m;
const CONNECTED: ReadonlySet<string> = new Set([
  'product/friends/friends-client/src/profile-friends-stats-view.tsx',
]);
const MAX_HOPS = 5;

const workspaces = readWorkspaces(ROOT).filter(
  (workspace) =>
    workspaceTier(workspace) !== 'apps' &&
    workspaceCategory(workspace) === 'client' &&
    workspace.manifest['language'] === 'typescript'
);
const ownerOf = workspaceOwner(workspaces, ROOT);
const sources = new Map(
  workspaceFiles(workspaces, 'src/**/*.tsx').map((path) => [
    path,
    resolve(ROOT, path),
  ])
);

const pathOfModule = new Map(
  [...sources.keys()].flatMap((path) => {
    const module = componentModule(path);
    return module === null ? [] : [[module, path] as const];
  })
);

const tsx = new Bun.Transpiler({ loader: 'tsx' });

function staticImports(code: string): string[] {
  return tsx
    .scanImports(code)
    .filter(({ kind }) => kind === 'import-statement')
    .map(({ path }) => path);
}

function importedPaths(path: string): readonly string[] {
  const file = sources.get(path);
  if (file === undefined) return [];
  const specifiers = staticImports(readFileSync(file, 'utf8'));
  return specifiers.flatMap((module) => {
    const example = module.endsWith('.example')
      ? path.replace(/[^/]+$/, `${module.split('/').at(-1) ?? ''}.tsx`)
      : undefined;
    const found =
      example ?? pathOfModule.get(resolveComponentImport(path, module));
    return found === undefined ? [] : [found];
  });
}

function shownIn(stories: readonly string[]): ReadonlySet<string> {
  const shown = new Set(stories);
  let frontier = [...stories];
  for (let hop = 0; hop < MAX_HOPS && frontier.length > 0; hop++) {
    frontier = [...new Set(frontier.flatMap(importedPaths))].filter(
      (path) => !shown.has(path)
    );
    for (const path of frontier) shown.add(path);
  }
  return shown;
}

function text(path: string): string {
  return readFileSync(resolve(ROOT, path), 'utf8');
}

function mustBeShown(path: string): boolean {
  const owner = ownerOf(path);
  return (
    !CONNECTED.has(path) &&
    ((owner !== undefined &&
      isComponentPackage({ name: owner.name, tier: workspaceTier(owner) })) ||
      path.endsWith('-view.tsx')) &&
    DRAWS_A_WAIT.test(text(path))
  );
}

test('waiting coverage follows static value imports and re-exports only', () => {
  expect(
    staticImports(`
    import { Page } from './page';
    import type { State } from './state';
    import { type Model } from './model';
    export { default as View } from './view';
    export * from './shared';
    export type { Item } from './item';
    const maybe = () => import('./lazy');
  `)
  ).toEqual(['./page', './view', './shared']);
});

test('every component that draws a wait has a story that shows it waiting', () => {
  const shown = shownIn(
    [...sources.keys()].filter(
      (path) => path.endsWith('.stories.tsx') && WAITING_EXPORT.test(text(path))
    )
  );
  const unseen = [...pathOfModule.values()].filter(
    (path) => mustBeShown(path) && !shown.has(path)
  );
  expect(unseen).toEqual([]);
});
