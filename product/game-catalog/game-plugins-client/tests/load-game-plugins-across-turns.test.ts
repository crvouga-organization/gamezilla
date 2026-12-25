import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { loadGamePluginsAcrossTurns } from '@product/game-plugins-client/load-game-plugins-across-turns';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@product/game-plugins-shared/game-plugins';

test('each game module loads on its own turn and matches the registries', async () => {
  const source = await Bun.file(
    new URL('../src/load-game-plugins-across-turns.ts', import.meta.url)
  ).text();
  expect(source.includes("from '@product/chess-root-client/")).toBe(false);
  expect(source.includes('@product/chess-game-shared/')).toBe(false);
  expect(
    source.includes("import('@product/chess-root-client/chess-game-client')")
  ).toBe(true);
  let turns = 0;
  const loaded = await loadGamePluginsAcrossTurns(async () => {
    turns += 1;
  });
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
