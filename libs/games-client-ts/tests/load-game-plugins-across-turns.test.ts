import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@libs/games-client-ts/game-plugins.client';
import { loadGamePluginsAcrossTurns } from '@libs/games-client-ts/load-game-plugins-across-turns';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@libs/games-shared-ts/game-plugins';

test('each game module loads on its own turn and matches the registries', async () => {
  const source = await Bun.file(
    new URL('../src/load-game-plugins-across-turns.ts', import.meta.url)
  ).text();
  expect(source.includes("from '@libs/chess-root-client-ts/")).toBe(false);
  expect(source.includes('@libs/chess-game-shared-ts/')).toBe(false);
  expect(
    source.includes("import('@libs/chess-root-client-ts/chess-game-client')")
  ).toBe(true);
  let turns = 0;
  const loaded = await loadGamePluginsAcrossTurns(
    () =>
      new Promise<void>((resolve) => {
        turns += 1;

        resolve();
      })
  );
  expect(turns).toBeGreaterThanOrEqual(10);
  expect(loaded.definitions.map((game) => game.id)).toEqual(
    GAME_DEFINITIONS.map((game) => game.id)
  );
  expect(loaded.clients.map((client) => client.id)).toEqual(
    GAME_CLIENT_DEFINITIONS.map((client) => client.id)
  );
  expect(loaded.turnGames.games.map((game) => game.rules.id)).toEqual(
    PLAYABLE_GAME_DEFINITIONS.map((game) => game.id)
  );
});
