import { expect, test } from 'bun:test';
import { CONTENT_QUERIES } from '@libs/game-puzzle-shared-ts/content-query-registry';
import { puzzleContentPublications } from '@libs/game-puzzle-shared-ts/content-tables';
import { MANAGED_IMPLICIT_COLUMN_NAMES } from '@pkgs/db-schema-root-shared-ts/types';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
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
