import { expect, test } from 'bun:test';
import { CONTENT_QUERIES } from '@libs/game-puzzle-shared-ts/content-query-registry';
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

const PACKS = 12;
const stamp = '2026-10-23T00:00:00.000Z';
const MOST_STATEMENTS = 12;

const packId = (pack: number): string => `${contentQueryId(pack)}-edition`;
const attemptId = (pack: number, slot: number): string =>
  `attempt-${String(pack)}-${String(slot)}`;

function attemptRows() {
  return Array.from({ length: PACKS }, (_, pack) =>
    [0, 1, 2].map((slot) => [
      attemptId(pack, slot),
      'alice',
      contentQueryId(100 + pack * 3 + slot),
      `${contentQueryId(100 + pack * 3 + slot)}-edition`,
      'pile',
      'ordinary',
      pack === 3 && slot === 2 ? null : packId(pack),
      `position-${attemptId(pack, slot)}`,
      pack * 3 + slot,
      1,
      stamp,
      stamp,
      null,
    ])
  ).flat();
}

type AttemptRow = ReturnType<typeof attemptRows>[number];

async function seedAttempts(
  fixture: ContentFixture,
  attempts: readonly AttemptRow[]
): Promise<void> {
  await insertRows(
    fixture,
    attempts,
    (chunk) => sql`
      INSERT INTO puzzle_content_attempts (
        id, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id,
        current_position_id, activity_order, rules_version, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[10], row[11], row[12]]))}
    `
  );
  await insertRows(
    fixture,
    attempts.map((row) => [
      row[7],
      'alice',
      row[0],
      null,
      '{}',
      false,
      stamp,
      stamp,
      null,
    ]),
    (chunk) => sql`
      INSERT INTO puzzle_content_positions (
        id, owner_id, attempt_id, parent_id, history, conflicted, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8]]))}
    `
  );
}

async function seedCompletions(
  fixture: ContentFixture,
  attempts: readonly AttemptRow[]
): Promise<void> {
  await insertRows(
    fixture,
    attempts
      .filter((row) => String(row[0]).endsWith('-0'))
      .map((row) => [
        `done-${String(row[0])}`,
        'alice',
        row[2],
        row[3],
        row[0],
        row[7],
        '{}',
        stamp,
        stamp,
        null,
      ]),
    (chunk) => sql`
      INSERT INTO puzzle_content_completions (
        id, owner_id, puzzle_id, puzzle_revision_id, attempt_id, position_id,
        statistics, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9]]))}
    `
  );
}

async function seedPackAttempts(fixture: ContentFixture): Promise<void> {
  await seedLargeContentCatalogue(fixture);
  const attempts = attemptRows();
  await seedAttempts(fixture, attempts);
  await seedCompletions(fixture, attempts);
}

const unfinishedIn = (revisionId: string, gameId = 'pile') => ({
  name: 'puzzleContentAttemptsOwned',
  params: { gameId, packRevisionId: revisionId, unfinishedOnly: true },
});

const queries = [
  ...Array.from({ length: PACKS }, (_, pack) => unfinishedIn(packId(pack))),
  unfinishedIn('never-played'),
  unfinishedIn(packId(0), 'other-game'),
  {
    name: 'puzzleContentAttemptsOwned',
    params: { gameId: 'pile', sourceId: `${contentQueryId(100)}-edition` },
  },
  {
    name: 'puzzleContentAttemptsOwned',
    params: { gameId: 'pile', packRevisionId: packId(1) },
  },
];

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
    resolveAuth: () =>
      new Promise((resolve) => {
        resolve(fixture.env);
      }),
    getSql: () => fixture.db,
    queries: queryRegistry(CONTENT_QUERIES),
    mutations: mutationRegistry([]),
    pubsub: {
      publish: () => Promise.resolve(undefined),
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

// regression: pack-attempts-read-once-per-batch
test('every pack’s unfinished attempts are read together and answered as if read alone', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedPackAttempts(fixture);
    const alone = await oneAtATime(fixture);
    const { answers, contentStatements } = await oneBatch(fixture);

    expect(JSON.stringify(answers)).toBe(JSON.stringify(alone));
    expect(JSON.stringify(answers[0]).includes(attemptId(0, 1))).toBe(true);
    expect(JSON.stringify(answers[0]).includes(attemptId(0, 0))).toBe(false);
    expect(contentStatements.length).toBeLessThanOrEqual(MOST_STATEMENTS);
    expect(
      contentStatements.filter((statement) =>
        statement.includes('FROM puzzle_content_attempts')
      )
    ).toHaveLength(3);
  });
}, 30_000);
