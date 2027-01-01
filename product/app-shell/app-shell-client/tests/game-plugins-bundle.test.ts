import { expect, test } from 'bun:test';
import { basename, dirname } from 'node:path';
import {
  CLIENT_STAGES,
  DEFERRED_SCREEN_ENTRIES,
  GAME_RULE_ENTRIES,
} from '@product/app-shell-client/game-chunks';
import {
  GAME_PLUGIN_STAGE,
  GAME_RULES_STAGE,
  NAVIGATION_STAGE,
  NEW_SPACE_STAGE,
} from '@product/app-shell-client/start-stages';

const REPO = new URL('../../../../', import.meta.url);

async function importedGameModules(path: string): Promise<readonly string[]> {
  const source = await Bun.file(new URL(path, REPO)).text();
  return [...source.matchAll(/import\(\s*'([^']+)'/g)]
    .map((match) => basename(match[1] ?? ''))
    .sort();
}

async function importedPaths(entry: string): Promise<readonly string[]> {
  const root = new URL(entry, REPO).pathname;
  const files = [root];
  for (const { path } of new Bun.Transpiler({ loader: 'ts' }).scanImports(
    await Bun.file(root).text()
  ))
    if (/^(@product\/|\.)/.test(path))
      files.push(Bun.resolveSync(path, dirname(root)));
  const found = new Set<string>();
  for (const file of files) {
    const loader = file.endsWith('x') ? 'tsx' : 'ts';
    const imports = new Bun.Transpiler({ loader }).scanImports(
      await Bun.file(file).text()
    );
    for (const { kind, path } of imports)
      if (kind === 'dynamic-import')
        found.add(
          Bun.pathToFileURL(Bun.resolveSync(path, dirname(file))).href.replace(
            REPO.href,
            '/'
          )
        );
  }
  return [...found];
}

test('the game plugin bundle does not statically import every game', async () => {
  const source = await Bun.file(
    new URL('../src/game-plugins-bundle.ts', import.meta.url)
  ).text();
  expect(source.includes('game-plugins.client')).toBe(false);
  expect(source.includes('@product/game-plugins-shared/game-plugins')).toBe(
    false
  );
  expect(source.includes('loadGamePluginsAcrossTurns')).toBe(true);
});

test('every game has its own rules chunk and is staged with its client', async () => {
  const loaded = await importedGameModules(
    'product/game-catalog/game-plugins-shared/src/loaded-game-plugins.ts'
  );
  const clients = await importedGameModules(
    'product/game-catalog/game-plugins-client/src/load-game-plugins-across-turns.ts'
  );
  expect(loaded.length).toBeGreaterThan(0);
  expect(
    GAME_RULE_ENTRIES.map((entry) => basename(entry, '.ts')).sort()
  ).toEqual([...loaded]);
  expect(CLIENT_STAGES[GAME_RULES_STAGE]).toEqual(GAME_RULE_ENTRIES);
  const staged = CLIENT_STAGES[GAME_PLUGIN_STAGE].map((entry) =>
    basename(entry).replace(/\.tsx?$/, '')
  );
  expect(
    [...loaded, ...clients].filter((name) => !staged.includes(name))
  ).toEqual([]);
  for (const entry of CLIENT_STAGES[GAME_PLUGIN_STAGE])
    expect(await Bun.file(new URL(`.${entry}`, REPO)).exists(), entry).toBe(
      true
    );
});

test('result artwork is inline and never schedules its own download', async () => {
  const source = await Bun.file(
    new URL('product/play/game-ui-client/src/game-result/index.tsx', REPO)
  ).text();
  expect(source).toContain("from '@platform/ui-client/illustration'");
  expect(source).not.toContain("import('@platform/ui-client/illustration')");
  const chunks = DEFERRED_SCREEN_ENTRIES.flatMap((entry): readonly string[] =>
    typeof entry === 'string' ? [entry] : entry.entries
  );
  expect(chunks.filter((path) => path.includes('illustration'))).toEqual([]);
});

test('everything a new space downloads before it can open is warmed while the first screen is quiet', async () => {
  const entered = await importedPaths(
    'product/spaces/spaces-client/src/space-screen-module.ts'
  );
  expect(entered.length).toBeGreaterThan(3);
  const warmed = new Set<string>([
    ...CLIENT_STAGES[NAVIGATION_STAGE],
    ...CLIENT_STAGES[NEW_SPACE_STAGE],
  ]);
  expect(entered.filter((path) => !warmed.has(path))).toEqual([]);
  expect(
    CLIENT_STAGES[NEW_SPACE_STAGE].filter((path) => !entered.includes(path))
  ).toEqual([]);
});
