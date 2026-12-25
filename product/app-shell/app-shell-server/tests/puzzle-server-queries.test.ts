import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  puzzleContentAttemptsOwned,
  puzzleContentPackProgress,
} from '@libs/game-puzzle-shared-ts/attempt-query';
import { puzzleContentOwned } from '@libs/game-puzzle-shared-ts/content-queries';
import { CONTENT_TABLES } from '@libs/game-puzzle-shared-ts/content-tables';
import {
  packProgressBundleSql,
  unfinishedPackAttemptsBundleSql,
} from '@libs/runtime-server-ts/puzzle-attempt-bundle-sql';
import {
  serverPuzzleContentAttemptsOwned,
  serverPuzzleContentOwned,
  serverPuzzleContentPackProgress,
} from '@libs/runtime-server-ts/puzzle-server-queries';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { openPgClient } from '@pkgs/sql-client-postgres-server-ts/connect';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql, { retypeSql, type Sql } from '@pkgs/sql-root-shared-ts/sql';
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

test('serverPuzzleContentOwned reads documents, publications, drafts and revisions in 1 single statement', async () => {
  let statementCount = 0;
  const tracker = createMockWaveCtx((q) => {
    statementCount += 1;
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
  await serverPuzzleContentOwned.run(tracker.ctx, {
    gameId: 'game',
    afterId: '',
  });
  expect(tracker.getWaves()).toBe(1);
  expect(statementCount).toBe(1);
});

test('serverPuzzleContentAttemptsOwned.runMany overlaps pack and non-pack reads in 1 wave', async () => {
  const tracker = createMockWaveCtx(() => []);
  const res = await serverPuzzleContentAttemptsOwned.runMany?.(tracker.ctx, [
    {
      gameId: 'game',
      beforeOrder: Number.MAX_SAFE_INTEGER,
      beforeAt: '9999-12-31T23:59:59.999Z',
      beforeId: '',
      packRevisionId: 'pack-1',
      unfinishedOnly: true,
    },
    {
      gameId: 'game',
      beforeOrder: Number.MAX_SAFE_INTEGER,
      beforeAt: '9999-12-31T23:59:59.999Z',
      beforeId: '',
      unfinishedOnly: false,
    },
  ]);
  expect(tracker.getWaves()).toBe(1);
  expect(res).toHaveLength(2);
});

test('serverPuzzleContentAttemptsOwned reads attempts and all detail tables in 1 wave', async () => {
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
  const res = await serverPuzzleContentAttemptsOwned.run(tracker.ctx, {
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

test('serverPuzzleContentPackProgress reads boards, completions, positions and revisions in 1 wave', async () => {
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
  const res = await serverPuzzleContentPackProgress.run(tracker.ctx, {
    gameId: 'game',
  });
  expect(tracker.getWaves()).toBe(1);
  expect(res['puzzle_content_attempts']).toHaveLength(1);
});

async function seedPackProgressFixture(
  db: Awaited<ReturnType<typeof openPgClient>>['sqlClient'],
  now: string
): Promise<void> {
  await reconcilePostgresSchema(
    db,
    registerTables([...CONTENT_TABLES]),
    db.dbScope
  );
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, owner_id, document_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, created_at, updated_at)
    VALUES
      ('bundled:sokoban:pack:1', 'bundled', 'doc-pack', 'sokoban', 'pack', 1, 'Pack', '', 'easy', '{}', 1, ${now}, ${now}),
      ('bundled:sokoban:done-stars:1', 'bundled', 'doc-1', 'sokoban', 'puzzle', 1, 'Done Stars', '', 'easy', '{}', 1, ${now}, ${now}),
      ('bundled:sokoban:done-plain:1', 'bundled', 'doc-2', 'sokoban', 'puzzle', 1, 'Done Plain', '', 'easy', '{}', 1, ${now}, ${now}),
      ('bundled:sokoban:open:1', 'bundled', 'doc-3', 'sokoban', 'puzzle', 1, 'Open', '', 'easy', '{}', 1, ${now}, ${now})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_attempts (id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, created_at, updated_at)
    VALUES
      ('att-done-stars-old', 'alice', 'doc-1', 'bundled:sokoban:done-stars:1', 'sokoban', 'ordinary', 'bundled:sokoban:pack:1', 'pos-old', 1, 1, ${now}, ${now}),
      ('att-done-stars-new', 'alice', 'doc-1', 'bundled:sokoban:done-stars:1', 'sokoban', 'ordinary', 'bundled:sokoban:pack:1', 'pos-done-stars', 2, 1, ${now}, ${now}),
      ('att-done-plain', 'alice', 'doc-2', 'bundled:sokoban:done-plain:1', 'sokoban', 'ordinary', 'bundled:sokoban:pack:1', 'pos-done-plain', 3, 1, ${now}, ${now}),
      ('att-open', 'alice', 'doc-3', 'bundled:sokoban:open:1', 'sokoban', 'ordinary', 'bundled:sokoban:pack:1', 'pos-open', 4, 1, ${now}, ${now})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_positions (id, owner_id, attempt_id, parent_id, history, conflicted, created_at, updated_at)
    VALUES
      ('pos-old', 'alice', 'att-done-stars-old', ${null}, '{}', ${false}, ${now}, ${now}),
      ('pos-done-stars', 'alice', 'att-done-stars-new', ${null}, '{}', ${false}, ${now}, ${now}),
      ('pos-done-plain', 'alice', 'att-done-plain', ${null}, '{}', ${false}, ${now}, ${now}),
      ('pos-open', 'alice', 'att-open', ${null}, '{}', ${false}, ${now}, ${now})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_completions (id, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id, statistics, created_at, updated_at)
    VALUES
      ('comp-stars', 'alice', 'doc-1', 'bundled:sokoban:done-stars:1', 'att-done-stars-new', 'pos-done-stars', '{"stars":3}', ${now}, ${now}),
      ('comp-plain', 'alice', 'doc-2', 'bundled:sokoban:done-plain:1', 'att-done-plain', 'pos-done-plain', '{}', ${now}, ${now})
  `);
  await db.run(
    sql`UPDATE puzzle_content_attempts SET active_ms = 61000 WHERE id = 'att-open'`
  );
  await db.run(
    sql`UPDATE puzzle_content_completions SET best_moves = 12, best_duration_ms = 45000 WHERE id = 'comp-stars'`
  );
}

test('attempt bundle SQL avoids self-joins, unused CTEs, and payload LEFT JOIN indirection', () => {
  const progressSql = packProgressBundleSql({
    actor: 'alice',
    gameId: 'sokoban',
    bundled: 'bundled:sokoban:%',
  }).sql;
  expect(progressSql.match(/FROM puzzle_content_attempts/g) ?? []).toHaveLength(
    1
  );
  expect(progressSql).not.toContain('puzzle_content_drafts');
  expect(progressSql).not.toContain('LEFT JOIN sel');
  expect(progressSql).toContain('is_unfinished = 1');
  expect(progressSql).toContain('%"stars"%');

  const unfinishedSql = unfinishedPackAttemptsBundleSql({
    actor: 'alice',
    games: sql`'sokoban'`,
    older: sql`1 = 1`,
    packs: sql`'bundled:sokoban:p1:1'`,
    unfinished: sql`1 = 1`,
  }).sql;
  expect(
    unfinishedSql.match(/FROM puzzle_content_attempts/g) ?? []
  ).toHaveLength(1);
});

function sortedIds(rows: readonly Record<string, unknown>[] | undefined) {
  return (rows ?? []).map((r) => String(r['id'])).sort();
}

async function assertOwnedContentOnPostgres(
  db: Awaited<ReturnType<typeof openPgClient>>['sqlClient'],
  ctx: QueryCtx,
  now: string
): Promise<void> {
  await db.run(sql`
    INSERT INTO puzzle_content_documents (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, created_at, updated_at)
    VALUES
      ('doc-own-pub', 'alice', 'sokoban', 'puzzle', 'draft-own-pub', 'rev-own-pub', 1, 'published', ${now}, ${now}),
      ('doc-own-draft', 'alice', 'sokoban', 'puzzle', 'draft-own-only', ${null}, 0, 'draft', ${now}, ${now})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts (id, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted, validation_status, created_at, updated_at)
    VALUES
      ('draft-own-pub', 'doc-own-pub', 'alice', ${null}, 'Pub', '', 'easy', '{}', ${false}, 'valid', ${now}, ${now}),
      ('draft-own-only', 'doc-own-draft', 'alice', ${null}, 'Draft', '', 'easy', '{}', ${false}, 'valid', ${now}, ${now})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, owner_id, document_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, created_at, updated_at)
    VALUES
      ('rev-own-pub', 'alice', 'doc-own-pub', 'sokoban', 'puzzle', 1, 'Pub', '', 'easy', '{}', 1, ${now}, ${now})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, created_at, updated_at)
    VALUES
      ('doc-own-pub', 'alice', 'sokoban', 'puzzle', 'rev-own-pub', 1, 'published', ${now}, ${now}, ${now})
  `);
  expect(
    await serverPuzzleContentOwned.run(ctx, { gameId: 'sokoban', afterId: '' })
  ).toEqual(
    await puzzleContentOwned.run(ctx, { gameId: 'sokoban', afterId: '' })
  );
}

async function assertPackProgressOnPostgres(
  db: Awaited<ReturnType<typeof openPgClient>>['sqlClient'],
  now: string
): Promise<void> {
  await seedPackProgressFixture(db, now);
  const queryDb = {
    query: (statement: Sql<unknown>) =>
      db.query(retypeSql<Record<string, unknown>>(statement)),
  };
  const bundleRows = await queryDb.query(
    packProgressBundleSql({
      actor: 'alice',
      gameId: 'sokoban',
      bundled: 'bundled:sokoban:%',
    })
  );
  expect(
    sortedIds(bundleRows.filter((r) => r['row_kind'] === 'attempt'))
  ).toEqual(['att-done-stars-new', 'att-open']);
  expect(
    sortedIds(bundleRows.filter((r) => r['row_kind'] === 'position'))
  ).toEqual(['pos-done-stars', 'pos-open']);
  expect(
    sortedIds(bundleRows.filter((r) => r['row_kind'] === 'revision'))
  ).toEqual(['bundled:sokoban:open:1', 'bundled:sokoban:pack:1']);
  const ctx: QueryCtx = {
    db: queryDb,
    env: {
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'device-1',
      isAnon: false,
      now: () => new Date(now),
    },
  };
  expect(
    await serverPuzzleContentPackProgress.run(ctx, { gameId: 'sokoban' })
  ).toEqual(await puzzleContentPackProgress.run(ctx, { gameId: 'sokoban' }));
  const ownedParams = {
    gameId: 'sokoban',
    beforeOrder: Number.MAX_SAFE_INTEGER,
    beforeAt: '9999-12-31T23:59:59.999Z',
    beforeId: '',
    unfinishedOnly: false,
  };
  expect(await serverPuzzleContentAttemptsOwned.run(ctx, ownedParams)).toEqual(
    await puzzleContentAttemptsOwned.run(ctx, ownedParams)
  );
  await assertTimeIsRead(queryDb);
  await assertOwnedContentOnPostgres(db, ctx, now);
}

async function assertTimeIsRead(queryDb: QueryCtx['db']): Promise<void> {
  const unfinished = await queryDb.query(
    unfinishedPackAttemptsBundleSql({
      actor: 'alice',
      games: sql`'sokoban'`,
      older: sql`1 = 1`,
      packs: sql`'bundled:sokoban:pack:1'`,
      unfinished: sql`1 = 1`,
    })
  );
  const timeOf = (id: string) =>
    unfinished.find((row) => row['id'] === id)?.['active_ms'];
  expect(Number(timeOf('att-open'))).toBe(61_000);
  expect(timeOf('att-done-plain')).toBeNull();
}

test('packProgressBundleSql skips completed revisions and unstarred attempts on Postgres while matching reference queries', async () => {
  const pg = await startEmulatesPostgres({
    port: await freePostgresPort(),
    dataDir: mkdtempSync(join(tmpdir(), 'pg-pack-progress-')),
  });
  const { sqlClient: db } = await openPgClient({
    connectionString: pg.url,
    dbScope: createPostgresDbScope('public'),
    skipDefaultPublicPin: true,
  });
  try {
    await assertPackProgressOnPostgres(db, '2026-12-21T00:00:00.000Z');
  } finally {
    await db.disconnect();
    await pg.stop();
  }
});
