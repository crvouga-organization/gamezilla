import { expect, test } from 'bun:test';
import {
  puzzleContentAttemptsOwned,
  puzzleContentPackProgress,
} from '@libs/game-puzzle-shared-ts/attempt-query';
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

test('puzzleContentOwned reads documents, publications, drafts and revisions in 1 wave', async () => {
  const tracker = createMockWaveCtx((q) => {
    if (q.sql.includes('FROM puzzle_content_documents')) {
      return [
        {
          id: 'doc-1',
          working_draft_id: 'draft-1',
          published_revision_id: 'rev-1',
        },
      ];
    }
    return [];
  });
  await puzzleContentOwned.run(tracker.ctx, { gameId: 'game', afterId: '' });
  expect(tracker.getWaves()).toBe(1);
});

test('puzzleContentAttemptsOwned reads attempts and all detail tables in 1 wave', async () => {
  const tracker = createMockWaveCtx(() => [
    {
      row_kind: 'attempt',
      id: 'att-1',
      current_position_id: 'pos-1',
      mode: 'ordinary',
      source_id: 'rev-1',
      pack_revision_id: 'pack-1',
    },
    {
      row_kind: 'position',
      id: 'pos-1',
      attempt_id: 'att-1',
    },
  ]);
  const res = await puzzleContentAttemptsOwned.run(tracker.ctx, {
    gameId: 'game',
    beforeOrder: Number.MAX_SAFE_INTEGER,
    beforeAt: '9999-12-31T23:59:59.999Z',
    beforeId: '',
    unfinishedOnly: false,
  });
  expect(tracker.getWaves()).toBe(1);
  expect(res['puzzle_content_attempts']).toHaveLength(1);
  expect(res['puzzle_content_positions']).toHaveLength(1);
});

test('puzzleContentPackProgress reads boards, completions, positions and revisions in 1 wave', async () => {
  const tracker = createMockWaveCtx(() => [
    {
      row_kind: 'attempt',
      id: 'att-1',
      current_position_id: 'pos-1',
      mode: 'ordinary',
      source_id: 'bundled:game:p1:1',
      pack_revision_id: 'bundled:game:pack:1',
    },
    {
      row_kind: 'position',
      id: 'pos-1',
      attempt_id: 'att-1',
    },
  ]);
  const res = await puzzleContentPackProgress.run(tracker.ctx, {
    gameId: 'game',
  });
  expect(tracker.getWaves()).toBe(1);
  expect(res['puzzle_content_attempts']).toHaveLength(1);
});

test('puzzleContentDocumentsById reads documents, publications, drafts and revisions in one wave', async () => {
  const tracker = createMockWaveCtx(() => []);
  await puzzleContentDocumentsById.run(tracker.ctx, { ids: ['doc-1'] });
  expect(tracker.getWaves()).toBe(1);
});
