import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import type { sealChanges } from '@platform/sync-engine-snapshots-client/waiting-changes';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { PuzzleInteractionDb } from '@product/game-puzzle-client/puzzle-interaction-db';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { ratedStartKey } from '@product/game-puzzle-shared/rated-start-key';
import { consumeQuotaMutation } from '@product/permissions-shared/consume-quota-mutation';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { uniqueTables } from '@product/permissions-shared/world';

export const CLIENT = 'phone';
const OWNER = 'alice';
const LINE = 'e2e4 e7e5';
const SEEDED_AT = '2026-12-30T00:00:00.000Z';

export type TestDb = ReturnType<typeof SqlClientImplEmulatesSqlite.open>;
type QueuedRow = Parameters<typeof sealChanges>[1][number];

export async function openClient(onQueued: () => void = () => undefined) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...BILLING_TABLES, ...PUZZLE_TABLES]))
  );
  let nowMs = 1_798_675_200_000;
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const client = createMutationClient({
    db,
    createId,
    ids: { clientId: CLIENT },
    connectivity: { isOnline: () => true },
    onQueued,
    env: {
      actorId: OWNER,
      accountId: OWNER,
      deviceId: CLIENT,
      isAnon: false,
      now: () => new Date(nowMs),
      createId,
    },
  });
  return {
    db,
    client,
    recorder: new PuzzleInteractionDb(client, createId),
    advance: (ms: number) => {
      nowMs += ms;
    },
    nowMs: () => nowMs,
  };
}

export async function seedPuzzle(db: TestDb, puzzleId: string): Promise<void> {
  await db.run(sql`
    INSERT INTO chess_puzzles (
      id, fen, moves, rating, rating_deviation, position_key,
      created_at, updated_at
    ) VALUES (
      ${puzzleId}, ${'8/8/8/8/8/8/8/8 w - - 0 1'}, ${LINE},
      ${1500}, ${80}, ${puzzleId}, ${SEEDED_AT}, ${SEEDED_AT}
    )
  `);
}

export async function solvePuzzle(
  ctx: Awaited<ReturnType<typeof openClient>>,
  puzzleId: string,
  attemptKey: string
): Promise<void> {
  const key = ratedStartKey(puzzleId, ctx.nowMs());
  const charged = await ctx.client.mutate(consumeQuotaMutation, {
    id: key,
    quota: ACTION.puzzleRatedSolve,
    idempotencyKey: key,
    amount: 1,
  });
  if (!charged.ok) throw new Error('The solve was not charged');
  await ctx.recorder.appendRow({
    ownerId: OWNER,
    puzzleId,
    puzzleRating: 1500,
    kind: 'started',
    solveIdx: 0,
  });
  await ctx.recorder.appendRow({
    ownerId: OWNER,
    puzzleId,
    puzzleRating: 1500,
    kind: 'moved',
    uci: 'e7e5',
    correct: true,
    solveIdx: 1,
  });
  await ctx.recorder.finalizeRatedAttempt({
    attemptKey,
    ownerId: OWNER,
    puzzleId,
    puzzleRating: 1500,
    puzzleRatingDeviation: 80,
    solveIdx: 1,
    terminalKind: 'solved',
    scorePermille: 1000,
    followedLine: LINE,
  });
}

export async function readQueue(db: TestDb) {
  return db.query(sql<QueuedRow>`
    SELECT id, name, args, client_id, seq, created_at,
      origin_traceparent, origin_session_id, origin_build_sha, waits_until
    FROM sync_engine_mutations
    WHERE client_id = ${CLIENT} AND deleted_at IS NULL
    ORDER BY seq ASC, id ASC
  `);
}
