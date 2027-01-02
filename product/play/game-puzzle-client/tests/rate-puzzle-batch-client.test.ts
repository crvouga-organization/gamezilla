import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  endWaiting,
  sealChanges,
} from '@platform/sync-engine-snapshots-client/waiting-changes';
import { ratePuzzleAttemptArgs } from '@product/game-puzzle-shared/batch-puzzle-rating';
import {
  CLIENT,
  openClient,
  readQueue,
  seedPuzzle,
  solvePuzzle,
} from './rated-solving';

const EXPECTED_NAMES = [
  'consumeQuota',
  'appendPuzzleInteraction',
  'consumeQuota',
  'appendPuzzleInteraction',
  'ratePuzzleAttempt',
];

test('solo puzzle ratings fold across intervening starts, moves, and charges at the tail and survive flush', async () => {
  const ctx = await openClient();
  try {
    await seedPuzzle(ctx.db, 'chess/p1');
    await seedPuzzle(ctx.db, 'chess/p2');
    await solvePuzzle(ctx, 'chess/p1', 'att-1');
    ctx.advance(10_000);
    await solvePuzzle(ctx, 'chess/p2', 'att-2');

    const pending = await readQueue(ctx.db);
    expect(pending.map((row) => row.name)).toEqual(EXPECTED_NAMES);
    expect(pending.every((row) => row.waits_until !== null)).toBeTrue();
    const rateRow = pending.at(-1);
    const parsed = ratePuzzleAttemptArgs.parse(
      JSON.parse(rateRow?.args ?? '{}')
    );
    expect(parsed.puzzleId).toBe('chess/p2');
    expect(parsed.startedAt).toBeTruthy();
    expect(parsed.earlier?.map((entry) => entry.puzzleId)).toEqual([
      'chess/p1',
    ]);
    expect(parsed.earlier?.[0]?.startedAt).toBeTruthy();
    const localStarts = await ctx.db.query(sql<{ puzzle_id: string }>`
      SELECT puzzle_id FROM chess_puzzle_interactions
      WHERE kind = 'started' AND deleted_at IS NULL
      ORDER BY "at" ASC
    `);
    expect(localStarts.map((row) => row.puzzle_id)).toEqual([
      'chess/p1',
      'chess/p2',
    ]);
    const claims = await ctx.db.query(sql<{ mutation_id: string }>`
      SELECT DISTINCT mutation_id FROM sync_engine_optimistic_peer_rows
      WHERE table_name IN ('chess_puzzle_rating_events', 'chess_puzzle_profiles')
        AND deleted_at IS NULL
    `);
    expect(claims).toEqual([{ mutation_id: rateRow?.id ?? '' }]);

    expect(await endWaiting(ctx.db, CLIENT, ctx.nowMs())).toBeTrue();
    const sealed = await sealChanges(ctx.db, await readQueue(ctx.db));
    expect(sealed.map((row) => row.name)).toEqual(EXPECTED_NAMES);
  } finally {
    await ctx.db.disconnect();
  }
});

test('replaying the same puzzle keeps both ratings separate in causal order', async () => {
  const ctx = await openClient();
  try {
    await seedPuzzle(ctx.db, 'chess/p1');
    await solvePuzzle(ctx, 'chess/p1', 'att-1');
    ctx.advance(10_000);
    await solvePuzzle(ctx, 'chess/p1', 'att-2');

    const pending = await readQueue(ctx.db);
    const ratings = pending.filter((row) => row.name === 'ratePuzzleAttempt');
    expect(ratings).toHaveLength(2);
    for (const row of ratings) {
      const parsed = ratePuzzleAttemptArgs.parse(JSON.parse(row.args));
      expect(parsed.earlier).toBeUndefined();
    }
  } finally {
    await ctx.db.disconnect();
  }
});

test('mixed puzzle namespaces fall back to separate single-rating mutations', async () => {
  const ctx = await openClient();
  try {
    await seedPuzzle(ctx.db, 'chess/p1');
    await seedPuzzle(ctx.db, 'other/p2');
    await solvePuzzle(ctx, 'chess/p1', 'att-1');
    ctx.advance(10_000);
    await solvePuzzle(ctx, 'other/p2', 'att-2');

    const pending = await readQueue(ctx.db);
    const ratings = pending.filter((row) => row.name === 'ratePuzzleAttempt');
    expect(ratings).toHaveLength(2);
    for (const row of ratings) {
      const parsed = ratePuzzleAttemptArgs.parse(JSON.parse(row.args));
      expect(parsed.earlier).toBeUndefined();
    }
  } finally {
    await ctx.db.disconnect();
  }
});
