import { expect, test } from 'bun:test';
import { GAME_TILE_MOTIFS, gameMotif } from '../src/game-tile/index';
import { games } from '../storybook/fixtures/game-ids';

test('each game family is recognizable across its modes', () => {
  expect(new Set(Object.values(games).map(gameMotif))).toEqual(
    new Set(GAME_TILE_MOTIFS)
  );
  expect(gameMotif('quoridor-hill')).toBe(gameMotif(games.quoridor));
  for (const family of [games.wordTiles, games.lightCycles]) {
    for (const seats of [3, 4])
      expect(gameMotif(family + '-' + String(seats))).toBe(gameMotif(family));
  }
});
test('unregistered games never borrow another game’s identity', () => {
  for (const key of ['', 'missing', 'constructor', '__proto__'])
    expect(gameMotif(key)).toBeUndefined();
});
