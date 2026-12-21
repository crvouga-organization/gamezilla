import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import {
  puzzleContentAttemptsOwned,
  puzzleContentPackProgress,
} from '@libs/game-puzzle-shared-ts/attempt-query';
import { migrateHarnessPostgres } from '@libs/runtime-server-ts/migrate-harness-postgres';
import {
  serverPuzzleContentAttemptsOwned,
  serverPuzzleContentOwned,
  serverPuzzleContentPackProgress,
} from '@libs/runtime-server-ts/puzzle-server-queries';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import {
  adaptPgClientAsPool,
  openPgClient,
} from '@pkgs/sql-client-postgres-server-ts/connect';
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

test('serverPuzzleContentOwned reads documents, publications, drafts and revisions in 1 wave', async () => {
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
  await serverPuzzleContentOwned.run(tracker.ctx, {
    gameId: 'game',
    afterId: '',
  });
  expect(tracker.getWaves()).toBe(1);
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

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-puzzle-server-queries-')),
});

afterAll(async () => {
  await pg.stop();
});

const PACK_REV_ID = 'bundled:sokoban:pack-1:1';
const UNFINISHED_REV_ID = 'bundled:sokoban:p1:1';
const STARRED_REV_ID = 'bundled:sokoban:p2:1';
const UNSTARRED_REV_ID = 'bundled:sokoban:p3:1';

async function seedPackProgressFixtures(
  sqlClient: Awaited<ReturnType<typeof openPgClient>>['sqlClient'],
  actor: string,
  now: string
): Promise<void> {
  await sqlClient.run(sql`
    INSERT INTO puzzle_content_revisions (id, created_at, updated_at, owner_id, document_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, deleted_at)
    VALUES
      (${PACK_REV_ID}, ${now}, ${now}, ${'bundled'}, ${'bundled:sokoban:pack-1'}, ${'sokoban'}, ${'pack'}, ${1}, ${'Pack'}, ${''}, ${'easy'}, ${'{}'}, ${1}, ${null}),
      (${UNFINISHED_REV_ID}, ${now}, ${now}, ${'bundled'}, ${'bundled:sokoban:p1'}, ${'sokoban'}, ${'puzzle'}, ${1}, ${'P1'}, ${''}, ${'easy'}, ${'{"grid":1}'}, ${1}, ${null}),
      (${STARRED_REV_ID}, ${now}, ${now}, ${'bundled'}, ${'bundled:sokoban:p2'}, ${'sokoban'}, ${'puzzle'}, ${1}, ${'P2'}, ${''}, ${'easy'}, ${'{"grid":2}'}, ${1}, ${null}),
      (${UNSTARRED_REV_ID}, ${now}, ${now}, ${'bundled'}, ${'bundled:sokoban:p3'}, ${'sokoban'}, ${'puzzle'}, ${1}, ${'P3'}, ${''}, ${'easy'}, ${'{"grid":3}'}, ${1}, ${null})
  `);
  await sqlClient.run(sql`
    INSERT INTO puzzle_content_attempts (id, created_at, updated_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, deleted_at)
    VALUES
      (${'att-unfin'}, ${now}, ${now}, ${actor}, ${'bundled:sokoban:p1'}, ${UNFINISHED_REV_ID}, ${'sokoban'}, ${'ordinary'}, ${PACK_REV_ID}, ${'pos-unfin'}, ${3}, ${1}, ${null}),
      (${'att-star-old'}, ${now}, ${now}, ${actor}, ${'bundled:sokoban:p2'}, ${STARRED_REV_ID}, ${'sokoban'}, ${'ordinary'}, ${PACK_REV_ID}, ${'pos-star-old'}, ${1}, ${1}, ${null}),
      (${'att-star-new'}, ${now}, ${now}, ${actor}, ${'bundled:sokoban:p2'}, ${STARRED_REV_ID}, ${'sokoban'}, ${'ordinary'}, ${PACK_REV_ID}, ${'pos-star-new'}, ${2}, ${1}, ${null}),
      (${'att-nostar'}, ${now}, ${now}, ${actor}, ${'bundled:sokoban:p3'}, ${UNSTARRED_REV_ID}, ${'sokoban'}, ${'ordinary'}, ${PACK_REV_ID}, ${'pos-nostar'}, ${4}, ${1}, ${null})
  `);
  await sqlClient.run(sql`
    INSERT INTO puzzle_content_positions (id, created_at, updated_at, owner_id, attempt_id, parent_id, history, conflicted, deleted_at)
    VALUES
      (${'pos-unfin'}, ${now}, ${now}, ${actor}, ${'att-unfin'}, ${null}, ${'["u"]'}, ${false}, ${null}),
      (${'pos-star-old'}, ${now}, ${now}, ${actor}, ${'att-star-old'}, ${null}, ${'["o"]'}, ${false}, ${null}),
      (${'pos-star-new'}, ${now}, ${now}, ${actor}, ${'att-star-new'}, ${null}, ${'["n"]'}, ${false}, ${null}),
      (${'pos-nostar'}, ${now}, ${now}, ${actor}, ${'att-nostar'}, ${null}, ${'["x"]'}, ${false}, ${null})
  `);
  await sqlClient.run(sql`
    INSERT INTO puzzle_content_completions (id, created_at, updated_at, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id, statistics, deleted_at)
    VALUES
      (${'comp-star'}, ${now}, ${now}, ${actor}, ${'bundled:sokoban:p2'}, ${STARRED_REV_ID}, ${'att-star-new'}, ${'pos-star-new'}, ${'{"stars":3}'}, ${null}),
      (${'comp-nostar'}, ${now}, ${now}, ${actor}, ${'bundled:sokoban:p3'}, ${UNSTARRED_REV_ID}, ${'att-nostar'}, ${'pos-nostar'}, ${'{"moves":12}'}, ${null})
  `);
}

async function openMigratedPackProgressCtx(actor: string, now: string) {
  const dbScope = appPostgresDbScope();
  const { client, sqlClient } = await openPgClient({
    connectionString: pg.url,
    dbScope,
    skipDefaultPublicPin: true,
  });
  const pool = adaptPgClientAsPool(client, dbScope, pg.url, {
    skipDefaultPublicPin: true,
  });
  await migrateHarnessPostgres({ sqlClient, pool, now: () => Date.parse(now) });
  await seedPackProgressFixtures(sqlClient, actor, now);
  const queriesExecuted: string[] = [];
  const ctx: QueryCtx = {
    db: {
      query: (q) => {
        queriesExecuted.push(q.sql);
        return sqlClient.query(retypeSql<Record<string, unknown>>(q));
      },
    },
    env: {
      actorId: actor,
      accountId: actor,
      deviceId: 'device-1',
      isAnon: false,
      now: () => new Date(now),
    },
  };
  return { ctx, queriesExecuted, close: () => sqlClient.disconnect() };
}

test('serverPuzzleContentPackProgress and serverPuzzleContentAttemptsOwned match reference queries on Postgres without self-joins or unused detail scans', async () => {
  const harness = await openMigratedPackProgressCtx(
    '11111111-1111-4111-8111-111111111111',
    '2026-12-21T12:00:00.000Z'
  );
  try {
    const serverPack = await serverPuzzleContentPackProgress.run(harness.ctx, {
      gameId: 'sokoban',
    });
    const refPack = await puzzleContentPackProgress.run(harness.ctx, {
      gameId: 'sokoban',
    });
    expect(serverPack).toEqual(refPack);
    expect(
      (serverPack['puzzle_content_attempts'] ?? []).map((r) => r['id'])
    ).toEqual(['att-unfin', 'att-star-new']);
    expect(
      (serverPack['puzzle_content_positions'] ?? []).map((r) => r['id'])
    ).toEqual(['pos-star-new', 'pos-unfin']);
    expect(
      (serverPack['puzzle_content_revisions'] ?? []).map((r) => r['id'])
    ).toEqual([UNFINISHED_REV_ID, PACK_REV_ID]);

    const packSql = harness.queriesExecuted[0] ?? '';
    expect(packSql).toContain('comp_ids AS');
    expect(packSql).not.toContain('puzzle_content_drafts');
    expect(packSql).not.toContain('LEFT JOIN sel');
    expect(packSql).not.toContain('INNER JOIN (');

    const ownedParams = {
      gameId: 'sokoban',
      beforeOrder: Number.MAX_SAFE_INTEGER,
      beforeAt: '9999-12-31T23:59:59.999Z',
      beforeId: '',
      unfinishedOnly: false,
    };
    expect(
      await serverPuzzleContentAttemptsOwned.run(harness.ctx, ownedParams)
    ).toEqual(await puzzleContentAttemptsOwned.run(harness.ctx, ownedParams));
  } finally {
    await harness.close();
  }
});
