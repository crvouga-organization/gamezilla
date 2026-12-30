import { expect, test } from 'bun:test';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { composeSubs } from '@product/app-module-shared/compose';
import {
  GAME_PUZZLE_SERVER,
  gamePuzzleServers,
} from '@product/game-puzzle-shared/puzzle-sub-server';
import {
  createDeferredGamePuzzleSub,
  gamePuzzleSubs,
} from '@product/game-puzzle-shared/sub';
import { pileContent } from './pile-game';
import { env, openDb } from './rating-attempt-fixture';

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

test('deferred content mutations wait for the catalog before attempting a write', async () => {
  let loads = 0;
  const sub = createDeferredGamePuzzleSub({
    catalog: createPuzzlePacksCatalog([]),
    async ensureCatalog() {
      loads++;
      throw new Error('catalog offline');
    },
  });
  const create = (await sub.mutations()).find(
    (mutation) => mutation.name === 'createPuzzleContent'
  );
  if (!create || create.execution === 'server')
    throw new Error('Missing replicated puzzle creation');
  expect(loads).toBe(0);
  const db = await openDb();
  try {
    await expect(create.run({ tx: db, env: env(0) }, {})).rejects.toThrow(
      'catalog offline'
    );
    expect(loads).toBe(1);
  } finally {
    await db.disconnect();
  }
});
