import { expect, test } from 'bun:test';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@product/game-plugins-shared/game-plugins';
import {
  bringGame,
  loadSharedGame,
  sealLoadedGameDefinitions,
} from '@product/game-plugins-shared/loaded-game-plugins';

test('each shared game module stays behind its own dynamic import', async () => {
  const source = await Bun.file(
    new URL('../src/loaded-game-plugins.ts', import.meta.url)
  ).text();
  expect(source.includes("from '@product/chess-game-shared/")).toBe(false);
  expect(
    source.includes("import('@product/chess-game-shared/chess-game')")
  ).toBe(true);
});

test('dynamic shared loaders seal the same definitions and playable set as the registry', async () => {
  const [
    chess,
    connectFour,
    battleship,
    numberlink,
    sokoban,
    quoridor,
    wordTiles,
    hearts,
    pong,
    lightCycles,
  ] = await Promise.all([
    loadSharedGame.chess(),
    loadSharedGame.connectFour(),
    loadSharedGame.battleship(),
    loadSharedGame.numberlink(),
    loadSharedGame.sokoban(),
    loadSharedGame.quoridor(),
    loadSharedGame.wordTiles(),
    loadSharedGame.hearts(),
    loadSharedGame.pong(),
    loadSharedGame.lightCycles(),
  ]);
  const loaded = [
    chess,
    connectFour,
    battleship,
    numberlink,
    sokoban,
    ...quoridor,
    ...wordTiles,
    hearts,
    pong,
    ...lightCycles,
  ];
  const sealed = sealLoadedGameDefinitions(loaded);
  expect(sealed.definitions.map((game) => game.id)).toEqual(
    GAME_DEFINITIONS.map((game) => game.id)
  );
  expect(sealed.playable.map((game) => game.id)).toEqual(
    PLAYABLE_GAME_DEFINITIONS.map((game) => game.id)
  );
  expect(sealed.turnGames.games).toHaveLength(sealed.playable.length);

  const subset = sealLoadedGameDefinitions([connectFour, numberlink]);
  expect(subset.definitions.map((game) => game.id)).toEqual([
    'connect-four',
    'numberlink',
  ]);
  expect(subset.playable.map((game) => game.id)).toEqual(['connect-four']);
});

test('a game brings its rules together with what it shows', async () => {
  const [rules, screen] = await bringGame(loadSharedGame.chess, () =>
    Promise.resolve('board')
  );
  expect(rules).toBe(await loadSharedGame.chess());
  expect(screen).toBe('board');
});
