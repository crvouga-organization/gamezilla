import { expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createLogger } from '@platform/logger-shared/logger';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createInMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import {
  InitializePuzzleCatalog,
  type PuzzleCatalogSession,
  runInitializePuzzleCatalog,
} from '@product/chess-puzzle-server/initialize-puzzle-catalog';
import { chessPackageRootFromLoadFileModule } from '@product/chess-puzzle-server/load-file';
import { CHESS_PUZZLES_LOAD_FILE_RELATIVE } from '@product/chess-puzzle-server/load-file-constants';
import { chessDaily } from '@product/chess-puzzle-shared/chess-daily-puzzles';
import { puzzleCatalogueTopic } from '@product/game-puzzle-shared/puzzle-catalogue';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { csv } from './initialize-puzzle-catalog-fixture';

async function openCatalog(csv: string) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...GAME_PUZZLE_SUB.tables, syncEngineTopicSeq])
  );
  const store = new ObjectStoreImplInMemory();
  await writeUtf8(store, CHESS_PUZZLES_LOAD_FILE_RELATIVE, csv);
  const clock = { now: () => 1_700_000_000_000 };
  const logger = createLogger({
    name: 'test',
    level: 'silent',
    now: clock.now,
  });
  const pubsub = createInMemoryPubSub({ logger });
  const pushes: unknown[] = [];
  pubsub.subscribe(puzzleCatalogueTopic(), (push) => pushes.push(push));
  const retryDelays: number[] = [];
  const initialize = new InitializePuzzleCatalog(db, {
    loadFileStore: store,
    clock,
    connectionRetryTimers: {
      setTimeout(fn, ms) {
        retryDelays.push(ms);
        fn();
      },
    },
    logger,
    pubsub,
  });
  return {
    db,
    store,
    initialize,
    pushes,
    retryDelays,
    close: async () => {
      pubsub.close();
      await db.disconnect();
    },
  };
}

// regression: deploy-unseeded-chess-puzzle-catalog
test('an empty deployed catalog serves puzzles at the seed rating and wakes devices', async () => {
  const csv = await Bun.file(
    join(chessPackageRootFromLoadFileModule(), CHESS_PUZZLES_LOAD_FILE_RELATIVE)
  ).text();
  const catalog = await openCatalog(csv);
  try {
    const summary = await catalog.initialize.run();
    expect(summary?.rowsInserted).toBeGreaterThan(0);
    for (const ratingMin of [800, 1200, 1600]) {
      const response = await runQuery(
        {
          db: catalog.db,
          registry: Object.fromEntries(
            GAME_PUZZLE_SUB.queries.map((query) => [query.name, query])
          ),
          auth: {
            actorId: '5e7e71c0-0000-4000-8000-00000000c0de',
            accountId: '5e7e71c0-0000-4000-8000-00000000c0de',
            deviceId: 'device',
            isAnon: false,
            now: () => new Date(1_700_000_000_000),
          },
          nextCheckpoint: () => '1',
        },
        {
          name: 'chessPuzzlePool',
          params: { ratingMin, ratingMax: ratingMin + 399 },
        }
      );
      expect(response.status).toBe('ok');
      if (response.status !== 'ok' || !('tables' in response))
        throw new Error('pool query failed');
      expect(
        present(
          response.tables['chess_puzzles'],
          "response.tables['chess_puzzles']"
        ).length
      ).toBeGreaterThan(0);
    }
    expect(catalog.pushes).toEqual([
      { pushSeq: '1', tables: ['chess_puzzles'] },
    ]);
    const before = await catalog.db.query(
      sql<Record<string, unknown>>`SELECT * FROM chess_puzzles ORDER BY id`
    );
    await catalog.store.delete(CHESS_PUZZLES_LOAD_FILE_RELATIVE);
    expect(await catalog.initialize.run()).toBeNull();
    expect(
      await catalog.db.query(
        sql<Record<string, unknown>>`SELECT * FROM chess_puzzles ORDER BY id`
      )
    ).toEqual(before);
    expect(catalog.pushes).toHaveLength(1);
  } finally {
    await catalog.close();
  }
});

// regression: deploy-unseeded-chess-puzzle-catalog
test('initialization preserves a deliberately removed catalog', async () => {
  const catalog = await openCatalog('');
  try {
    await catalog.db.run(sql`
      INSERT INTO chess_puzzles (id, created_at, updated_at, deleted_at)
      VALUES ('removed', '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z')
    `);
    expect(await catalog.initialize.run()).toBeNull();
    expect(catalog.pushes).toEqual([]);
  } finally {
    await catalog.close();
  }
});

// regression: deploy-unseeded-chess-puzzle-catalog
test('an unusable initial catalog fails deployment instead of leaving an empty pool', async () => {
  const catalog = await openCatalog('id,fen,moves\nbroken,invalid,e2e4');
  try {
    await expect(catalog.initialize.run()).rejects.toThrow('no valid puzzles');
    expect(catalog.pushes).toEqual([]);
  } finally {
    await catalog.close();
  }
});

test('catalog initialization recovers when its first database query resets', async () => {
  const catalog = await openCatalog('');
  try {
    await catalog.db.run(sql`
      INSERT INTO chess_puzzles (id, created_at, updated_at)
      VALUES ('existing', '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z')
    `);
    const query = spyOn(catalog.db, 'query').mockRejectedValueOnce(
      Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
    );
    expect(await catalog.initialize.run()).toBeNull();
    expect(query).toHaveBeenCalledTimes(4);
    expect(catalog.retryDelays).toEqual([500]);
    expect(catalog.pushes).toEqual([]);
  } finally {
    await catalog.close();
  }
});

test('catalog initialization fails immediately when its database query is denied', async () => {
  const catalog = await openCatalog('');
  try {
    const denied = Object.assign(new Error('permission denied'), {
      code: '42501',
    });
    const query = spyOn(catalog.db, 'query').mockRejectedValueOnce(denied);
    await expect(catalog.initialize.run()).rejects.toBe(denied);
    expect(query).toHaveBeenCalledTimes(1);
    expect(catalog.retryDelays).toEqual([]);
  } finally {
    await catalog.close();
  }
});

test('a connection reset before commit rolls back seeding and retries the catalog', async () => {
  const catalog = await openCatalog(csv('seed', 1200));
  try {
    const transaction = catalog.db.transaction.bind(catalog.db);
    spyOn(catalog.db, 'transaction').mockImplementationOnce(
      <T>(load: (tx: SqlClient) => Promise<T>) =>
        transaction(async (tx) => {
          await load(tx);
          throw Object.assign(new Error('read ECONNRESET'), {
            code: 'ECONNRESET',
          });
        })
    );
    expect((await catalog.initialize.run())?.rowsInserted).toBe(1);
    expect(await catalog.initialize.run()).toBeNull();
    expect(catalog.retryDelays).toEqual([500]);
    expect(catalog.pushes).toHaveLength(1);
  } finally {
    await catalog.close();
  }
});

test('a catalog filled before the daily puzzles were planned gains only those it lacks', async () => {
  const [first, second, third] = present(chessDaily[0], 'season').puzzleIds;
  const ids = [first, second, third].map((id) => present(id, 'daily id'));
  const catalog = await openCatalog(
    await Bun.file(
      join(
        chessPackageRootFromLoadFileModule(),
        CHESS_PUZZLES_LOAD_FILE_RELATIVE
      )
    ).text()
  );
  try {
    await catalog.db.run(sql`
      INSERT INTO chess_puzzles (id, created_at, updated_at, deleted_at)
      VALUES ('older', '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z', NULL),
        (${ids[0]}, '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z')
    `);
    const daily = new Set(chessDaily.flatMap((season) => season.puzzleIds));
    expect((await catalog.initialize.run())?.rowsInserted).toBe(daily.size - 1);
    const rows = await catalog.db.query(
      sql<{
        id: string;
        deleted_at: string | null;
      }>`SELECT id, deleted_at FROM chess_puzzles`
    );
    expect(
      rows.filter((row) => !daily.has(row.id)).map((row) => row.id)
    ).toEqual(['older']);
    expect(rows.find((row) => row.id === ids[0])?.deleted_at).not.toBeNull();
    expect(rows.find((row) => row.id === ids[2])?.deleted_at).toBeNull();
    expect(catalog.pushes).toHaveLength(1);
    expect(await catalog.initialize.run()).toBeNull();
    expect(catalog.pushes).toHaveLength(1);
  } finally {
    await catalog.close();
  }
});

function failingCatalogSession(
  label: string,
  error: Error,
  closed: string[]
): PuzzleCatalogSession {
  return {
    sqlClient: {
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      query: () => Promise.reject(error),
      run: () => Promise.reject(error),
      transaction: () => Promise.reject(error),
      prepare: () => ({
        query: () => Promise.reject(error),
        run: () => Promise.reject(error),
      }),
    },
    close: async () => {
      closed.push(label);
    },
  };
}

test('runInitializePuzzleCatalog retries connection and query timeouts on a fresh session', async () => {
  const catalog = await openCatalog('');
  try {
    await catalog.db.run(sql`
      INSERT INTO chess_puzzles (id, created_at, updated_at)
      VALUES ('existing', '2026-10-05T07:25:00Z', '2026-10-05T07:25:00Z')
    `);
    const closed: string[] = [];
    const delays: number[] = [];
    const sessions: PuzzleCatalogSession[] = [
      failingCatalogSession(
        'connect-timeout',
        new Error('Connection terminated due to connection timeout'),
        closed
      ),
      failingCatalogSession(
        'query-timeout',
        new Error('Query read timeout'),
        closed
      ),
      {
        sqlClient: catalog.db,
        close: async () => {
          closed.push('healthy');
        },
      },
    ];
    let opened = 0;
    const summary = await runInitializePuzzleCatalog({
      openSession: () => {
        const next = sessions[opened++];
        if (next === undefined) throw new Error('unexpected extra session');
        return next;
      },
      loadFileStore: catalog.store,
      clock: { now: () => 1_700_000_000_000 },
      timers: {
        setTimeout(fn, ms) {
          delays.push(ms);
          fn();
        },
      },
      logger: createLogger({
        name: 'test',
        level: 'silent',
        now: () => 1_700_000_000_000,
      }),
      pubsub: null,
    });
    expect(summary).toBeNull();
    expect(opened).toBe(3);
    expect(closed).toEqual(['connect-timeout', 'query-timeout', 'healthy']);
    expect(delays).toEqual([500, 1000]);
  } finally {
    await catalog.close();
  }
});

test('an earlier release gains missing library rows once, preserving edits and removals', async () => {
  const catalog = await openCatalog(csv('starter', 1200));
  try {
    await catalog.initialize.run();
    const file = 'scripts/fixtures/chess-library.csv.zst';
    const extra =
      'new01,6Qk/p1p3pp/4N3/1p6/2q1r1n1/2B5/PP4PP/3R1R1K b - - 0 28,h8g8 f1f8,598,75,99,5000,mate mateIn1,,';
    const source = [csv('starter', 1800), extra].join('\n');
    await catalog.store.put(
      file,
      new Uint8Array(Bun.zstdCompressSync(source)),
      'application/zstd'
    );
    expect((await catalog.initialize.run())?.rowsInserted).toBe(1);
    expect(await catalog.initialize.run()).toBeNull();
    const [original] = await catalog.db.query(
      sql<{
        rating: number;
      }>`SELECT rating FROM chess_puzzles WHERE id = 'starter'`
    );
    expect(original?.rating).toBe(1200);
    await catalog.db.run(
      sql`UPDATE chess_puzzles SET deleted_at = '2026-12-01T00:00:00Z' WHERE id = 'new01'`
    );
    expect(await catalog.initialize.run()).toBeNull();
    expect(catalog.pushes).toHaveLength(2);
  } finally {
    await catalog.close();
  }
});
