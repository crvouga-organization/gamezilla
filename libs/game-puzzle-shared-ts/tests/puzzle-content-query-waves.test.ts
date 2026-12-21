import { expect, test } from 'bun:test';
import { puzzleContentAttemptsOwned } from '@libs/game-puzzle-shared-ts/attempt-query';
import { puzzleContentDocumentsById } from '@libs/game-puzzle-shared-ts/content-document-query';
import { puzzleContentOwned } from '@libs/game-puzzle-shared-ts/content-queries';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';

function createMockWaveCtx(
  respond: (q: Sql<unknown>) => readonly Record<string, unknown>[]
) {
  let waves = 0;
  let inFlight = 0;
  const ctx: QueryCtx = {
    db: {
      query: async (q: Sql<unknown>) => {
        if (inFlight === 0) waves += 1;
        inFlight += 1;
        await Promise.resolve();
        await Promise.resolve();
        inFlight -= 1;
        return [...respond(q)];
      },
    },
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'device-1',
      isAnon: false,
      now: () => new Date('2026-12-09T00:00:00.000Z'),
    },
  };
  return { ctx, getWaves: () => waves };
}

test('puzzleContentOwned reads documents, publications, drafts and revisions in one wave', async () => {
  const tracker = createMockWaveCtx(() => []);
  await puzzleContentOwned.run(tracker.ctx, { gameId: 'game', afterId: '' });
  expect(tracker.getWaves()).toBe(1);
});

test('puzzleContentAttemptsOwned reads attempts and details in one wave', async () => {
  const tracker = createMockWaveCtx(() => []);
  await puzzleContentAttemptsOwned.run(tracker.ctx, {
    gameId: 'game',
    beforeOrder: Number.MAX_SAFE_INTEGER,
    beforeAt: '9999-12-31T23:59:59.999Z',
    beforeId: '',
    unfinishedOnly: false,
  });
  expect(tracker.getWaves()).toBe(1);
});

test('puzzleContentDocumentsById reads documents, publications, drafts and revisions in one wave', async () => {
  const tracker = createMockWaveCtx(() => []);
  await puzzleContentDocumentsById.run(tracker.ctx, { ids: ['doc-1'] });
  expect(tracker.getWaves()).toBe(1);
});

test('puzzleContentAttemptsOwned orders mixed activity_order, Date/string timestamps, and null ties descending', async () => {
  const rows = [
    { a_id: 'null-order', a_activity_order: null, a_updated_at: null },
    {
      a_id: 'tie-a',
      a_activity_order: 2,
      a_updated_at: new Date('2026-12-09T01:00:00.000Z'),
    },
    {
      a_id: 'tie-b',
      a_activity_order: '2',
      a_updated_at: '2026-12-09T01:00:00.000Z',
    },
    {
      a_id: 'newer-ts',
      a_activity_order: 2,
      a_updated_at: new Date('2026-12-09T02:00:00.000Z'),
    },
    { a_id: 'null-ts', a_activity_order: 2, a_updated_at: null },
    { a_id: 'top', a_activity_order: 5n, a_updated_at: null },
  ];
  const tracker = createMockWaveCtx(() => rows);
  const result = await puzzleContentAttemptsOwned.run(tracker.ctx, {
    gameId: 'game',
    beforeOrder: Number.MAX_SAFE_INTEGER,
    beforeAt: '9999-12-31T23:59:59.999Z',
    beforeId: '',
    unfinishedOnly: false,
  });
  expect(result['puzzle_content_attempts']?.map((row) => row['id'])).toEqual([
    'top',
    'newer-ts',
    'tie-b',
    'tie-a',
    'null-ts',
    'null-order',
  ]);
});

test('puzzleContentAttemptsOwned rethrows unexpected database errors', async () => {
  const tracker = createMockWaveCtx(() => {
    throw new Error('connection lost');
  });
  await expect(
    puzzleContentAttemptsOwned.run(tracker.ctx, {
      gameId: 'game',
      beforeOrder: Number.MAX_SAFE_INTEGER,
      beforeAt: '9999-12-31T23:59:59.999Z',
      beforeId: '',
      unfinishedOnly: false,
    })
  ).rejects.toThrow('connection lost');
});
