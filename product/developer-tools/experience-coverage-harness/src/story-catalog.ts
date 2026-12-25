import { posix } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { isFeaturePackage } from '@product/ui-quality-shared/component-packages';
import { matchChangedStoryIds } from '@product/ui-quality-shared/presets';
import { expandVisualScenarios, formFactorForWidth } from './manifest';
import {
  matchesScopeAndPattern,
  type ScreenScenarioSpec,
  type StoryCatalogEntry,
  screenCaptionOf,
  type UiClipScope,
} from './scoring';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStory(raw: Record<string, unknown>, key: string): boolean {
  if (raw['type'] === 'docs') {
    const imports = raw['storiesImports'];
    if (
      Array.isArray(imports) &&
      imports.every(text) &&
      !('subtype' in raw) &&
      !('exportName' in raw)
    )
      return false;
  } else if (
    raw['type'] === 'story' &&
    raw['subtype'] === 'story' &&
    text(raw['exportName'])
  )
    return true;
  throw new TypeError('Unexpected Storybook entry for ' + key);
}

function entry(key: string, raw: unknown): StoryCatalogEntry | null {
  if (!isRecord(raw) || !text(key) || raw['id'] !== key)
    throw new TypeError('Invalid Storybook identity for ' + key);
  const { title, name, importPath, tags } = raw;
  if (
    !text(title) ||
    !text(name) ||
    !text(importPath) ||
    !Array.isArray(tags) ||
    !tags.every(text)
  )
    throw new TypeError('Invalid Storybook metadata for ' + key);
  if (!isStory(raw, key)) return null;
  return { id: key, type: 'story', title, name, importPath, tags };
}

export function storyCatalog(index: unknown): StoryCatalogEntry[] {
  if (!isRecord(index) || index['v'] !== 5 || !isRecord(index['entries']))
    throw new TypeError('Malformed or unsupported Storybook index');
  const stories: StoryCatalogEntry[] = [];
  for (const [key, raw] of Object.entries(index['entries'])) {
    const parsed = entry(key, raw);
    if (parsed) stories.push(parsed);
  }
  if (!stories.length) throw new Error('Empty Storybook catalog');
  return stories.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const root = findWorkspaceRoot(import.meta.dirname);
const ownerOf = workspaceOwner(readWorkspaces(root), root);
const storyPaths = {
  story: (path: string) =>
    path.startsWith('../')
      ? posix.join('product/developer-tools/storybook-harness', path)
      : path,
  owner: (path: string) => ownerOf(path)?.path,
};
function isProductClientSource(file: string): boolean {
  const workspace = ownerOf(file);
  return (
    workspace !== undefined &&
    isFeaturePackage({
      name: workspace.name,
      tier: workspaceTier(workspace),
    }) &&
    workspaceCategory(workspace) === 'client' &&
    file.startsWith(workspace.path + '/src/')
  );
}

export function collectScenarios(options: {
  readonly stories: readonly StoryCatalogEntry[];
  readonly scope: UiClipScope;
  readonly pattern?: RegExp;
  readonly changedFiles?: readonly string[];
  readonly limit?: number;
}): ScreenScenarioSpec[] {
  const eligible = options.stories.filter((story) =>
    matchesScopeAndPattern(story, options.scope, options.pattern)
  );
  const changedStoryIds =
    options.changedFiles &&
    options.changedFiles.length > 0 &&
    options.changedFiles.every(
      (file) => file.endsWith('.stories.tsx') || isProductClientSource(file)
    )
      ? matchChangedStoryIds(options.changedFiles, eligible, storyPaths)
      : null;
  const scenarios: ScreenScenarioSpec[] = [];
  for (const story of eligible) {
    if (changedStoryIds?.size && !changedStoryIds.has(story.id)) continue;
    const expanded = expandVisualScenarios(story);
    if (!expanded.length) throw new Error('No viewports for story ' + story.id);
    for (const scenario of expanded) {
      scenarios.push({
        key: `${story.id}${scenario.suffix}`,
        storyId: story.id,
        title: story.title,
        storyName: story.name,
        width: scenario.width,
        height: scenario.height,
        formFactor: formFactorForWidth(scenario.width),
        suffix: scenario.suffix,
        globals: scenario.globals,
        caption: screenCaptionOf({
          title: story.title,
          storyName: story.name,
          width: scenario.width,
          globals: scenario.globals,
        }),
      });
    }
  }
  return options.limit !== undefined
    ? scenarios.slice(0, options.limit)
    : scenarios;
}
