import { expect, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@product/game-plugins-shared/game-plugins';
import { PUZZLE_GAME_OUTLINES } from '@product/game-plugins-shared/puzzle-game-outlines';

test('the outlines name every game whose puzzles can be opened by a link', () => {
  const { games } = createTurnGames(
    PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
  );
  expect(PUZZLE_GAME_OUTLINES.linked).toEqual(
    games.flatMap(({ rules, capabilities: { puzzles } }) =>
      puzzles === undefined
        ? []
        : [{ id: rules.id, namespace: puzzles.namespace }]
    )
  );
});

test('the outlines hold the daily schedule of every game made of puzzle packs', () => {
  const packed = PUZZLE_GAME_OUTLINES.daily.filter(
    ({ source }) => source === 'puzzle-packs'
  );
  expect(packed.map(({ id, daily }) => ({ id, daily }))).toEqual(
    GAME_DEFINITIONS.flatMap(({ id, puzzlePacks }) =>
      puzzlePacks?.daily === undefined ? [] : [{ id, daily: puzzlePacks.daily }]
    )
  );
});
