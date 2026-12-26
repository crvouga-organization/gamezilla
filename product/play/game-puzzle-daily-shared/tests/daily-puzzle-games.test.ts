import { expect, test } from 'bun:test';
import { dailyPuzzleGamesOf } from '@product/game-puzzle-daily-shared/daily-puzzle-games';

test('Daily Puzzles use one schedule per game and prefer the feed when both sources exist', () => {
  const feed = [{ firstNumber: 1, puzzleIds: ['a'] }];
  const packs = [{ firstNumber: 1, puzzleIds: ['b'] }];
  const turnGame = { capabilities: { puzzles: { daily: feed } } };
  const puzzlePacks = { daily: packs };
  expect(
    dailyPuzzleGamesOf([
      { id: 'neither' },
      { id: 'feed', turnGame },
      { id: 'packs', puzzlePacks },
      { id: 'both', turnGame, puzzlePacks },
      {
        id: 'feed-without-schedule',
        turnGame: { capabilities: { puzzles: {} } },
        puzzlePacks,
      },
    ])
  ).toEqual([
    { id: 'feed', source: 'puzzle-feed', daily: feed },
    { id: 'packs', source: 'puzzle-packs', daily: packs },
    { id: 'both', source: 'puzzle-feed', daily: feed },
    { id: 'feed-without-schedule', source: 'puzzle-packs', daily: packs },
  ]);
});
