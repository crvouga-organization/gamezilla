import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import ts from 'typescript';

const root = join(import.meta.dirname, '../../../..');
const ambientSources = new Set([
  join(root, 'platform/std/ts-reset-shared/src/ts-reset.ts'),
  join(root, 'platform/ui/ui-client/src/lingui-augmentation.ts'),
]);

function nearestProject(source: string): string | undefined {
  return ts.findConfigFile(dirname(join(root, source)), ts.sys.fileExists);
}

// regression: storybook-docgen-loads-repository-project
test('Pong board metadata uses its source project instead of every repository test', () => {
  expect(
    nearestProject('product/games/pong/pong-client/src/pong-board.tsx')
  ).toBe(join(root, 'libs/tsconfig.json'));
});

test('every story owner scopes metadata roots to production sources and declarations', () => {
  for (const tier of ['libs', 'pkgs']) {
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
          /-client-ts[\\/]src[\\/]/.test(file)
        ) &&
        !file.endsWith('.d.ts') &&
        !ambientSources.has(file)
    );
    expect(unrelated).toEqual([]);
    for (const name of readdirSync(join(root, tier))) {
      if (!name.endsWith('-client-ts')) continue;
      const source = join(root, tier, name, 'src');
      if (!ts.sys.directoryExists(source)) continue;
      const stories = ts.sys.readDirectory(
        source,
        ['.tsx'],
        [],
        ['**/*.stories.tsx']
      );
      if (!stories.length) continue;
      expect(ts.findConfigFile(source, ts.sys.fileExists)).toBe(
        metadataProject
      );
      for (const story of stories) expect(sources.has(story)).toBe(true);
    }
  }
});
