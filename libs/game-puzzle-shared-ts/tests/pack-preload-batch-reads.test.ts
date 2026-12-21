import { expect, test } from 'bun:test';
import { BUNDLED_OWNER_ID } from '@libs/game-puzzle-shared-ts/bundled-content';
import {
  puzzleContentEditions,
  puzzleContentPackItems,
} from '@libs/game-puzzle-shared-ts/content-detail-queries';
import { CONTENT_QUERIES } from '@libs/game-puzzle-shared-ts/content-query-registry';
import {
  puzzleContentPublications,
  puzzleContentRevisions,
} from '@libs/game-puzzle-shared-ts/content-tables';
import {
  puzzleContentTopic,
  puzzlePlatformContentTopic,
} from '@libs/game-puzzle-shared-ts/content-topic-map';
import { MANAGED_IMPLICIT_COLUMN_NAMES } from '@pkgs/db-schema-root-shared-ts/types';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql, { bulk, retypeSql, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';
import type { ContentFixture } from './content-fixture';
import {
  contentQueryId,
  insertRows,
  seedLargeContentCatalogue,
  withContentQueryFixture,
} from './content-query-fixture';

const PACKS = 30;
const PUZZLES_PER_PACK = 32;

const revisionId = (index: number): string =>
  `${contentQueryId(index)}-edition`;

const packQueries = Array.from({ length: PACKS }, (_, pack) => [
  {
    name: 'puzzleContentEditions',
    params: {
      ids: Array.from({ length: PUZZLES_PER_PACK }, (_, item) =>
        revisionId(pack * PUZZLES_PER_PACK + item)
      ),
    },
  },
  {
    name: 'puzzleContentPackItems',
    params: { revisionId: revisionId(pack) },
  },
]).flat();

const queries = [
  ...packQueries,
  { name: 'puzzleContentEditions', params: { ids: ['never-published'] } },
  { name: 'puzzleContentPackItems', params: { revisionId: 'never-published' } },
  { name: 'puzzleContentEditions', params: { ids: [] } },
];

async function seedPacks(fixture: ContentFixture): Promise<void> {
  await seedLargeContentCatalogue(fixture);
  const rows = Array.from({ length: PACKS }, (_, pack) =>
    [2, 0, 1].map((position) => [
      `item-${String(pack)}-${String(position)}`,
      revisionId(pack),
      `puzzle-${String(position)}`,
      position,
    ])
  ).flat();
  await insertRows(
    fixture,
    rows,
    (chunk) => sql`
      INSERT INTO puzzle_content_pack_items (
        id, pack_revision_id, puzzle_id, position
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3]]))}
    `
  );
}

async function oneAtATime(fixture: ContentFixture) {
  const answers: unknown[] = [];
  for (const query of queries)
    answers.push(
      await runQuery(
        {
          db: fixture.db,
          registry: queryRegistry(CONTENT_QUERIES),
          auth: fixture.env,
          nextCheckpoint: () => '1',
        },
        query
      )
    );
  return answers;
}

async function oneBatch(fixture: ContentFixture) {
  const statements: string[] = [];
  const read = fixture.db.query.bind(fixture.db);
  fixture.db.query = (statement) => {
    statements.push(statement.sql);
    return read(statement);
  };
  const app = createSyncApp({
    resolveAuth: async () => fixture.env,
    getSql: () => fixture.db,
    queries: queryRegistry(CONTENT_QUERIES),
    mutations: mutationRegistry([]),
    pubsub: {
      publish: async () => undefined,
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    },
    now: () => 1_700_000_000_000,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  const response = await app.request('http://test/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries }),
  });
  const body = z
    .object({ responses: z.array(z.unknown()) })
    .parse(await response.json());
  return {
    answers: body.responses,
    contentStatements: statements.filter((statement) =>
      statement.includes('puzzle_content_')
    ),
  };
}

// regression: pack-preload-read-once-per-pack
test('a first visit’s pack queries are read together and answered as if read alone', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedPacks(fixture);
    const alone = await oneAtATime(fixture);
    const { answers, contentStatements } = await oneBatch(fixture);

    expect(JSON.stringify(answers)).toBe(JSON.stringify(alone));
    expect(contentStatements).toHaveLength(2);
    const firstOk = z
      .object({
        status: z.literal('ok'),
        tables: z.object({
          puzzle_content_publications: z.array(
            z.record(z.string(), z.unknown())
          ),
        }),
      })
      .parse(answers[0]);
    const firstPub = firstOk.tables.puzzle_content_publications[0];
    expect(firstPub).toBeDefined();
    expect(Object.keys(firstPub ?? {}).sort()).toEqual(
      [
        ...MANAGED_IMPLICIT_COLUMN_NAMES,
        ...Object.keys(puzzleContentPublications._slice.columns),
      ].sort()
    );
  });
}, 30_000);

const SAMPLE_GAME = 'sample-game';

async function seedCatalogEntries(fixture: ContentFixture): Promise<void> {
  const stamp = '2026-12-18T00:00:00.000Z';
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_publications (
      id, owner_id, game_id, kind, published_revision_id, publication_count,
      status, published_at, created_at, updated_at
    ) VALUES
      ('pack-1', ${BUNDLED_OWNER_ID}, ${SAMPLE_GAME}, 'pack', 'pack-1-rev', 1, 'published', ${stamp}, ${stamp}, ${stamp}),
      ('pub-1', 'author-1', ${SAMPLE_GAME}, 'puzzle', 'pub-1-rev', 1, 'published', ${stamp}, ${stamp}, ${stamp})
  `);
  await fixture.db.run(sql`
    INSERT INTO puzzle_content_revisions (
      id, owner_id, document_id, game_id, kind, edition, title,
      description, difficulty, definition, rules_version, created_at, updated_at
    ) VALUES
      ('pack-1-rev', ${BUNDLED_OWNER_ID}, 'pack-1', ${SAMPLE_GAME}, 'pack', 1, 'Starter Pack', '', 1, '{}', 1, ${stamp}, ${stamp}),
      ('pub-1-rev', 'author-1', 'pub-1', ${SAMPLE_GAME}, 'puzzle', 1, 'Community Puzzle', '', 2, '{}', 1, ${stamp}, ${stamp})
  `);
}

function assertCatalogAnswer(
  answer: unknown,
  revId: string,
  expectedRevKeys: readonly string[]
): void {
  const parsed = z
    .object({
      status: z.literal('ok'),
      tables: z.object({
        puzzle_content_publications: z.array(z.record(z.string(), z.unknown())),
        puzzle_content_revisions: z.array(z.record(z.string(), z.unknown())),
      }),
    })
    .parse(answer);
  expect(parsed.tables.puzzle_content_publications).toHaveLength(1);
  expect(parsed.tables.puzzle_content_revisions).toHaveLength(1);
  expect(parsed.tables.puzzle_content_revisions[0]?.['id']).toBe(revId);
  expect(
    Object.keys(parsed.tables.puzzle_content_revisions[0] ?? {}).sort()
  ).toEqual([...expectedRevKeys]);
}

test('puzzleContentPlatformPacks and puzzleContentPublished read publications and revisions in one joined statement each', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedCatalogEntries(fixture);
    const read = fixture.db.query.bind(fixture.db);
    const statements: string[] = [];
    fixture.db.query = (statement) => {
      statements.push(statement.sql);
      return read(statement);
    };
    const deps = {
      db: fixture.db,
      registry: queryRegistry(CONTENT_QUERIES),
      auth: fixture.env,
      nextCheckpoint: () => '1',
    };
    const packAnswer = await runQuery(deps, {
      name: 'puzzleContentPlatformPacks',
      params: { gameId: SAMPLE_GAME },
    });
    expect(
      statements.filter((s) => s.includes('puzzle_content_'))
    ).toHaveLength(1);
    statements.length = 0;

    const pubAnswer = await runQuery(deps, {
      name: 'puzzleContentPublished',
      params: { gameId: SAMPLE_GAME },
    });
    expect(
      statements.filter((s) => s.includes('puzzle_content_'))
    ).toHaveLength(1);
    const expectedRevKeys = [
      ...MANAGED_IMPLICIT_COLUMN_NAMES,
      ...Object.keys(puzzleContentRevisions._slice.columns),
    ].sort();
    assertCatalogAnswer(packAnswer, 'pack-1-rev', expectedRevKeys);
    assertCatalogAnswer(pubAnswer, 'pub-1-rev', expectedRevKeys);
  });
});

function editionRequestGroup(group: number): { readonly ids: string[] } {
  return {
    ids: Array.from({ length: 25 }, (_, i) => revisionId(group * 25 + i)),
  };
}

test('puzzleContentEditions chunks oversized Postgres IN batches in parallel with identical results', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedLargeContentCatalogue(fixture);
    const total = 250;
    const requests = Array.from({ length: 10 }, (_, group) =>
      editionRequestGroup(group)
    );
    const queryDb = {
      query: (statement: Sql<unknown>) =>
        fixture.db.query(retypeSql<Record<string, unknown>>(statement)),
    };
    const singleRun = await puzzleContentEditions.runMany?.(
      { db: queryDb, env: fixture.env },
      requests
    );

    const chunkParamCounts: number[] = [];
    const pgLikeDb = {
      dbScope: createPostgresDbScope('public'),
      query: (statement: Sql<unknown>) => {
        chunkParamCounts.push(statement.values.length);
        return queryDb.query(statement);
      },
    };
    const chunkedRun = await puzzleContentEditions.runMany?.(
      { db: pgLikeDb, env: fixture.env },
      requests
    );

    expect(chunkParamCounts).toHaveLength(3);
    expect(Math.max(...chunkParamCounts)).toBeLessThanOrEqual(96);
    expect(chunkParamCounts.reduce((a, b) => a + b, 0)).toBe(total);
    expect(chunkedRun).toEqual(singleRun);

    chunkParamCounts.length = 0;
    const smallRequests = [editionRequestGroup(0)];
    const smallSingle = await puzzleContentEditions.runMany?.(
      { db: queryDb, env: fixture.env },
      smallRequests
    );
    const smallPg = await puzzleContentEditions.runMany?.(
      { db: pgLikeDb, env: fixture.env },
      smallRequests
    );
    expect(chunkParamCounts).toEqual([25]);
    expect(smallPg).toEqual(smallSingle);
  });
}, 30_000);

test('bundled puzzleContentEditions and puzzleContentPackItems cache under puzzlePlatformContentTopic', () => {
  expect(
    puzzleContentEditions.sharedCacheTopicFor?.({
      ids: ['bundled:garden:p1:aaa', 'bundled:garden:p2:bbb'],
    })
  ).toBe(puzzlePlatformContentTopic);
  expect(
    puzzleContentEditions.sharedCacheTopicFor?.({
      ids: ['bundled:garden:p1:aaa', 'user-edition-1'],
    })
  ).toBe(puzzleContentTopic);
  expect(
    puzzleContentPackItems.sharedCacheTopicFor?.({
      revisionId: 'bundled:garden:pack-1:aaa',
    })
  ).toBe(puzzlePlatformContentTopic);
  expect(
    puzzleContentPackItems.sharedCacheTopicFor?.({
      revisionId: 'user-pack-1',
    })
  ).toBe(puzzleContentTopic);
});
