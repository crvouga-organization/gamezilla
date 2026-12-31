import { expect, test } from 'bun:test';
import { composeSubs } from '@product/app-module-shared/compose';
import {
  GAME_PUZZLE_SERVER,
  gamePuzzleServers,
} from '@product/game-puzzle-shared/puzzle-sub-server';
import {
  createDeferredGamePuzzleSub,
  GAME_PUZZLE_SUB,
  gamePuzzleSubs,
} from '@product/game-puzzle-shared/sub';
import { pileContent } from './pile-game';

test('a puzzle-only registration mounts shared persistence and injects its rules without a turn game', () => {
  const puzzlePacks = pileContent();
  const games = [{ id: 'pile', puzzlePacks }];
  expect(() => gamePuzzleSubs(games)).not.toThrow();
  const app = composeSubs(gamePuzzleSubs(games));
  expect(app.turnGames.games).toEqual([]);
  expect(app.puzzlePacksCatalog.byId('pile')).toBe(puzzlePacks);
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

test('puzzle sub mutation loaders preload batched puzzle ratings and compose content mutations', async () => {
  const puzzlePacks = pileContent();
  const games = [{ id: 'pile', puzzlePacks }];
  const app = composeSubs(gamePuzzleSubs(games));
  const [sub] = gamePuzzleSubs(games);
  expect(sub).toBeDefined();
  const baseMutations = await GAME_PUZZLE_SUB.mutations();
  const gameMutations = (await sub?.mutations()) ?? [];
  const deferredMutations = await createDeferredGamePuzzleSub({
    catalog: app.puzzlePacksCatalog,
    ensureCatalog: async () => undefined,
  }).mutations();
  expect(baseMutations.map((m) => m.name)).toContain('ratePuzzleAttempt');
  expect(gameMutations.map((m) => m.name)).toContain('ratePuzzleAttempt');
  expect(deferredMutations.map((m) => m.name)).toContain('ratePuzzleAttempt');
  expect(gameMutations.length).toBeGreaterThan(baseMutations.length);
  expect(deferredMutations.length).toBe(gameMutations.length);
});
