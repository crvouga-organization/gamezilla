import { expect, test } from 'bun:test';
import { dirname, join, sep } from 'node:path';
import ts from 'typescript';
import { tiers } from './tsconfig-lists';
import { repositoryWorkspace } from './workspace-model';

const root = join(import.meta.dirname, '../../../..');
const workspace = repositoryWorkspace();
const ambientSources = new Set([
  join(root, 'platform/std/ts-reset-shared/src/ts-reset.ts'),
  join(root, 'platform/ui/ui-client/src/lingui-augmentation.ts'),
]);

function nearestProject(source: string): string | undefined {
  return ts.findConfigFile(dirname(join(root, source)), ts.sys.fileExists);
}

function tierProject(source: string): string {
  return join(root, source.split('/')[0] ?? '', 'tsconfig.json');
}

function isClientSource(file: string): boolean {
  const [dir = '', source] = file
    .slice(root.length + 1)
    .split(`${sep}src${sep}`);
  const owner = workspace.byDir.get(dir.replaceAll(sep, '/'));
  return source !== undefined && owner?.category === 'client';
}

// regression: storybook-docgen-loads-repository-project
test('Pong board metadata uses its source project instead of every repository test', () => {
  const board = 'product/games/pong/pong-client/src/pong-board.tsx';
  expect(nearestProject(board)).toBe(tierProject(board));
});

test('every story owner scopes metadata roots to production sources and declarations', () => {
  let stories = 0;
  for (const tier of tiers(workspace.globs)) {
    const metadataProject = join(root, tier, 'tsconfig.json');
    const config = ts.readConfigFile(metadataProject, ts.sys.readFile);
    expect(config.error).toBeUndefined();
    const parsed = ts.parseJsonConfigFileContent(
      config.config,
      ts.sys,
      dirname(metadataProject)
    );
    expect(parsed.errors).toEqual([]);
    const sources = new Set(parsed.fileNames);
    const unrelated = parsed.fileNames.filter(
      (file) =>
        !(
          file.startsWith(dirname(metadataProject) + sep) &&
          isClientSource(file)
        ) &&
        !file.endsWith('.d.ts') &&
        !ambientSources.has(file)
    );
    expect(unrelated).toEqual([]);
    for (const { dir, category, language } of workspace.packages) {
      if (category !== 'client' || language !== 'typescript') continue;
      const source = join(root, dir, 'src');
      if (!dir.startsWith(`${tier}/`) || !ts.sys.directoryExists(source))
        continue;
      const components = ts.sys.readDirectory(
        source,
        ['.tsx'],
        [],
        ['**/*.stories.tsx']
      );
      if (!components.length) continue;
      expect(ts.findConfigFile(source, ts.sys.fileExists)).toBe(
        metadataProject
      );
      for (const story of components) expect(sources.has(story)).toBe(true);
      stories += components.length;
    }
  }
  expect(stories).toBeGreaterThan(100);
});
