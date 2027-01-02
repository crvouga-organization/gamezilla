import { expect, test } from 'bun:test';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { appendPuzzleInteractionMutation } from '@product/game-puzzle-shared/append-puzzle-interaction-mutation';
import { RATE_PUZZLE_SHARED_LATER } from '@product/game-puzzle-shared/batch-puzzle-rating';
import { puzzleFeedByIdQuery } from '@product/game-puzzle-shared/by-id-query';
import { STEPS_SHARED_LATER } from '@product/game-puzzle-shared/change-attempt-mutation';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { arrangeAttempt, replayFirstMove } from './attempt-fixture';
import { withContentFixture } from './content-fixture';

const POSITION = { attemptId: 'attempt', positionId: 'one' };
const STEP = {
  ...POSITION,
  parentId: 'start',
  command: { kind: 'play' as const, action: 'take1' },
};
const START = { ...POSITION, revisionId: 'edition', packRevisionId: null };

test('a result is shared within seconds, and what only its owner sees may wait', () => {
  const interaction = (kind: 'solved' | 'moved') =>
    appendPuzzleInteractionMutation.sharedLater?.waitsMs({
      ownerId: 'alice',
      interactionId: 'interaction',
      puzzleId: 'puzzle',
      puzzleRating: 1500,
      solveIdx: 0,
      kind,
    });
  expect(interaction('solved')).toBe(2_000);
  expect(interaction('moved')).toBe(300_000);
  expect(STEPS_SHARED_LATER.waitsMs(STEP)).toBe(30_000);
  expect(
    startPuzzleAttemptMutation(
      createPuzzlePacksCatalog([])
    ).sharedLater?.waitsMs(START)
  ).toBe(300_000);
});

test('solo puzzle ratings batch across a visit and skip only unrelated puzzle starts and charges', async () => {
  const first = {
    ownerId: 'alice',
    puzzleId: 'chess/p1',
    attemptKey: 'a1',
    solveIdx: 0,
    puzzleRating: 1500,
    puzzleRatingDeviation: 80,
    outcome: 'solved' as const,
    scorePermille: 1000,
  };
  const second = { ...first, puzzleId: 'chess/p2', attemptKey: 'a2' };
  expect(ratePuzzleAttemptMutation.sharedLater).toBe(RATE_PUZZLE_SHARED_LATER);
  expect(RATE_PUZZLE_SHARED_LATER.waitsMs(first)).toBe(300_000);
  const { ownerId: _ownerId, ...earlier } = first;
  expect(RATE_PUZZLE_SHARED_LATER.takesIn?.join(first, second, 5_000)).toEqual({
    ...second,
    earlier: [earlier],
  });
  expect(
    RATE_PUZZLE_SHARED_LATER.takesIn?.join(
      first,
      { ...first, attemptKey: 'a1-repeat' },
      5_000
    )
  ).toBeNull();
  const maySkip = RATE_PUZZLE_SHARED_LATER.takesIn?.maySkip;
  const check = (name: string, args: Record<string, unknown>) =>
    maySkip?.({ name, args: JSON.stringify(args) }, first, second);
  expect(check('consumeQuota', { quota: 'puzzle.rated.solve' })).toBeTrue();
  expect(check('consumeQuota', { quota: 'puzzle.play.start' })).toBeFalse();
  expect(
    check('appendPuzzleInteraction', { ownerId: 'alice', puzzleId: 'chess/p2' })
  ).toBeTrue();
  expect(
    check('appendPuzzleInteraction', { ownerId: 'bob', puzzleId: 'chess/p2' })
  ).toBeFalse();
  expect(check('appendPuzzleInteraction', { ownerId: 'alice' })).toBeFalse();
  expect(
    check('appendPuzzleInteraction', { ownerId: 'alice', puzzleId: 'chess/p1' })
  ).toBeFalse();
  expect(
    maySkip?.({ name: 'consumeQuota', args: '{bad-json' }, first, second)
  ).toBeFalse();
  expect(check('savePuzzleFeedSettings', { ownerId: 'alice' })).toBeFalse();
  await withContentFixture(async (f) => {
    expect(
      await RATE_PUZZLE_SHARED_LATER.takesIn?.forget(
        { tx: f.db, env: f.env },
        first,
        second
      )
    ).toEqual({});
  });
});

test('solo puzzle ratings absorb only matching waiting puzzle starts', () => {
  const first = {
    ownerId: 'alice',
    puzzleId: 'chess/p1',
    attemptKey: 'a1',
    solveIdx: 0,
    puzzleRating: 1500,
    puzzleRatingDeviation: 80,
    outcome: 'solved' as const,
    scorePermille: 1000,
  };
  const absorb = RATE_PUZZLE_SHARED_LATER.absorbs;
  const startAt = '2027-01-01T00:00:00.000Z';
  const waiting = (id: string, args: Record<string, unknown>) => ({
    id,
    name: 'appendPuzzleInteraction',
    args: JSON.stringify(args),
    createdAt: startAt,
  });
  expect(
    absorb?.(
      waiting('s1', {
        ownerId: 'alice',
        puzzleId: 'chess/p1',
        kind: 'started',
      }),
      first
    )
  ).toEqual({ ...first, startedAt: startAt });
  expect(
    absorb?.(
      waiting('m1', { ownerId: 'alice', puzzleId: 'chess/p1', kind: 'moved' }),
      first
    )
  ).toBeNull();
  expect(
    absorb?.(
      waiting('s2', {
        ownerId: 'alice',
        puzzleId: 'chess/p2',
        kind: 'started',
      }),
      first
    )
  ).toBeNull();
});

test('a step that was passed before it was sent leaves no position behind', async () => {
  await withContentFixture(async (f) => {
    await arrangeAttempt(f);
    await replayFirstMove(f);
    await f.db.run(sql`
      INSERT INTO puzzle_content_positions (id, parent_id, created_at, updated_at)
      VALUES (${'two'}, ${'one'}, ${new Date(0).toISOString()}, ${new Date(0).toISOString()})
    `);
    const next = { ...STEP, parentId: 'one', positionId: 'two' };
    const forget = (from: typeof STEP, to: typeof STEP) =>
      f.db.transaction(async (tx) =>
        STEPS_SHARED_LATER.takesIn?.forget({ tx, env: f.env }, from, to)
      );
    expect(await forget(STEP, next)).toEqual({
      puzzle_content_positions: ['one'],
    });
    expect(
      await f.db.query(sql<{ id: string; parent_id: string | null }>`
        SELECT id, parent_id FROM puzzle_content_positions ORDER BY id
      `)
    ).toEqual([
      { id: 'start', parent_id: null },
      { id: 'two', parent_id: 'start' },
    ]);
    await expect(forget(next, next)).rejects.toThrow('its own position');
  });
});

test('a linked puzzle is answered by the device only when it is here', async () => {
  const held = puzzleFeedByIdQuery.heldByNewOwner;
  if (typeof held !== 'function') throw new Error('it looks for the puzzle');
  const isHere = (rows: readonly { readonly id: string }[]) =>
    held(
      { db: { query: async () => [...rows] }, env: { actorId: 'alice' } },
      { id: 'puzzle' }
    );
  expect(await isHere([])).toBeFalse();
  expect(await isHere([{ id: 'puzzle' }])).toBeTrue();
});

test('rating a puzzle reads everything it needs before it starts', () => {
  const asked: string[] = [];
  const ask = async (statement: { readonly sql: string }) => {
    asked.push(statement.sql);
    return [];
  };
  const tx: Pick<SqlTx, 'query' | 'run'> = {
    query: ask,
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  };
  ratePuzzleAttemptMutation.readAhead?.(tx, {
    ownerId: 'alice',
    puzzleId: 'puzzle',
    attemptKey: 'attempt',
    solveIdx: 0,
    puzzleRating: 1500,
    puzzleRatingDeviation: 80,
    outcome: 'solved',
    scorePermille: 1000,
  });
  expect(asked).toHaveLength(5);
});
