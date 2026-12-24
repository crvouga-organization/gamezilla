import { expect, test } from 'bun:test';
import {
  GAME_PUZZLE_SERVER,
  gamePuzzleServers,
} from '@product/game-puzzle-shared/puzzle-sub-server';
import { gamePuzzleSubs } from '@product/game-puzzle-shared/sub';
import { composeSubs } from '@product/app-module-shared/compose';
import { pileContent } from './pile-game';

test('a puzzle-only registration mounts shared persistence and injects its rules without a turn game', () => {
  const puzzleContent = pileContent();
  const games = [{ id: 'pile', puzzleContent }];
  expect(() => gamePuzzleSubs(games)).not.toThrow();
  const app = composeSubs(gamePuzzleSubs(games));
  expect(app.turnGames.games).toEqual([]);
  expect(app.puzzleContents.byId('pile')).toBe(puzzleContent);
  expect(app.tableNames).toContain('puzzle_content_attempts');
  expect(Object.values(app.queries).map((query) => query.name)).toContain(
    'puzzleContentPublished'
  );
  expect(app.sessionQueries).not.toContain('puzzleContentPublished');
  expect(app.sessionQueries).not.toContain('puzzleContentOwned');
  expect(app.sessionQueries).not.toContain('puzzleContentAttemptsOwned');
  expect(gamePuzzleServers(games)).toEqual([GAME_PUZZLE_SERVER]);
  expect(gamePuzzleSubs([{ id: 'plain' }])).toEqual([]);
  expect(gamePuzzleServers([{ id: 'plain' }])).toEqual([]);
});
