import { expect, test } from 'bun:test';
import { basename } from 'node:path';
import {
  CLIENT_STAGES,
  GAME_RULE_ENTRIES,
} from '@product/app-shell-client/game-chunks';
import {
  GAME_PLUGIN_STAGE,
  GAME_RULES_STAGE,
} from '@product/app-shell-client/start-stages';

const REPO = new URL('../../../../', import.meta.url);

async function importedGameModules(path: string): Promise<readonly string[]> {
  const source = await Bun.file(new URL(path, REPO)).text();
  return [...source.matchAll(/import\(\s*'([^']+)'/g)]
    .map((match) => basename(match[1] ?? ''))
    .sort();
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
