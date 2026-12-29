import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  MutationUploadQueue,
  retainsLocalRowsOnRejection,
} from '@platform/sync-engine-client/mutation-upload-queue';
import { healOptimisticPeerOrphans } from '@platform/sync-engine-client/optimistic-peer-rows';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { changePuzzleAttemptMutation } from '@product/game-puzzle-shared/change-attempt-mutation';
import { choosePuzzleContinuationMutation } from '@product/game-puzzle-shared/choose-attempt-position-mutation';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import { restartPuzzleAttemptMutation } from '@product/game-puzzle-shared/restart-attempt-mutation';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { startPuzzlePlaytestMutation } from '@product/game-puzzle-shared/start-playtest-mutation';
import { uniqueTables } from '@product/permissions-shared/world';

const CLIENT = 'phone';
const AT = '2026-12-03T23:03:45.716Z';
const GAME = 'pile';

type AttemptDb = ReturnType<typeof SqlClientImplEmulatesSqlite.open>;
type KeptMutation = ReturnType<typeof keptAttemptMutations>[number];

function keptAttemptMutations() {
  const catalog = createPuzzlePacksCatalog([]);
  return [
    restartPuzzleAttemptMutation(catalog),
    startPuzzleAttemptMutation(catalog),
    startPuzzlePlaytestMutation(catalog),
    changePuzzleAttemptMutation(catalog),
    choosePuzzleContinuationMutation,
  ];
}

async function openAttemptDb(): Promise<AttemptDb> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(
    db,
    registerTables(uniqueTables([...CONTENT_TABLES]))
  );
  return db;
}

function insertAttempt(db: AttemptDb, id: string) {
  return db.run(sql`
    INSERT INTO puzzle_content_attempts (
      id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id,
      current_position_id, activity_order, rules_version,
      created_at, updated_at, deleted_at
    ) VALUES (
      ${id}, ${'alice'}, ${'puzzle'}, ${'edition'}, ${GAME},
      ${'ordinary'}, ${null}, ${`${id}-position`}, ${1}, ${1},
      ${AT}, ${AT}, ${null}
    )
  `);
}

function insertMarker(db: AttemptDb, attemptId: string, mutationId: string) {
  return db.run(sql`
    INSERT INTO sync_engine_optimistic_peer_rows (
      id, table_name, row_id, mutation_id, created_at, updated_at, deleted_at
    ) VALUES (
      ${`marker-${mutationId}`}, ${'puzzle_content_attempts'}, ${attemptId},
      ${mutationId}, ${AT}, ${AT}, ${null}
    )
  `);
}

function insertMutation(db: AttemptDb, id: string, name: string, seq: number) {
  return db.run(sql`
    INSERT INTO sync_engine_mutations (
      id, name, args, client_id, seq, created_at, updated_at, deleted_at
    ) VALUES (
      ${id}, ${name}, ${'{}'}, ${CLIENT}, ${seq}, ${AT}, ${AT}, ${null}
    )
  `);
}

async function seedRefusedRestart(db: AttemptDb): Promise<void> {
  await insertAttempt(db, 'fresh-attempt');
  await insertAttempt(db, 'other-attempt');
  await insertMutation(db, 'restart-1', 'restartPuzzleAttempt', 1);
  await insertMutation(db, 'rate-1', ratePuzzleAttemptMutation.name, 2);
  await insertMarker(db, 'fresh-attempt', 'restart-1');
  await insertMarker(db, 'other-attempt', 'rate-1');
}

function rejectedBatch(db: AttemptDb, restart: KeptMutation | undefined) {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const queue = new MutationUploadQueue({
    db,
    bus: createTableChangeBus(),
    clientId: () => CLIENT,
    timers,
    now: clock.now,
    onError: () => undefined,
    retainsLocalRows: (name) =>
      retainsLocalRowsOnRejection(name === restart?.name ? restart : undefined),
    postBatch: async (rows) => ({
      ok: true,
      serverTimeMs: clock.now(),
      ackSeq: rows.at(-1)?.seq ?? 0,
      verdicts: rows.map((row) => ({
        mutationId: row.id,
        status: 'rejected' as const,
        code: 'PUZZLE_ATTEMPT_UNAVAILABLE',
        message: 'Open one of your saved puzzle attempts.',
      })),
    }),
  });
  return { clock, queue };
}

async function waitUntilUploaded(
  db: AttemptDb,
  clock: { advance: (ms: number) => void }
): Promise<void> {
  for (let step = 0; step < 40; step += 1) {
    const pending = await db.query(
      sql<{ n: number }>`
        SELECT COUNT(*) AS n FROM sync_engine_mutations WHERE deleted_at IS NULL
      `
    );
    if (Number(pending[0]?.n ?? 0) === 0) return;
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    clock.advance(50);
  }
}

async function rejectPendingMutations(
  db: AttemptDb,
  restart: KeptMutation | undefined
): Promise<void> {
  const { clock, queue } = rejectedBatch(db, restart);
  queue.start();
  try {
    await waitUntilUploaded(db, clock);
  } finally {
    await queue.stop();
  }
}

async function expectFreshAttemptRemains(db: AttemptDb): Promise<void> {
  await healOptimisticPeerOrphans(
    db,
    {
      puzzle_content_attempts: [],
      puzzle_content_positions: [],
      puzzle_content_completions: [],
      puzzle_content_revisions: [],
      puzzle_content_drafts: [],
    },
    AT
  );
  expect(
    await db.query(
      sql<{ id: string }>`
        SELECT id FROM puzzle_content_attempts
        WHERE deleted_at IS NULL
        ORDER BY id
      `
    )
  ).toEqual([{ id: 'fresh-attempt' }]);
}

// regression: play-again-removes-fresh-attempt
test('a refused restart leaves the new attempt after the server omits it', async () => {
  const kept = keptAttemptMutations();
  expect(kept.map((mutation) => mutation.retainRowsOnRejection)).toEqual([
    true,
    true,
    true,
    true,
    true,
  ]);
  const db = await openAttemptDb();
  try {
    await seedRefusedRestart(db);
    await rejectPendingMutations(
      db,
      kept.find((mutation) => mutation.name === 'restartPuzzleAttempt')
    );
    await expectFreshAttemptRemains(db);
  } finally {
    await db.disconnect();
  }
});
