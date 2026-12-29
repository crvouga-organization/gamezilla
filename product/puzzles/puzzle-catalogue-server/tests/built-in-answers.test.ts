import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import { CONTENT_QUERIES } from '@product/game-puzzle-shared/content-query-registry';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { SeedBuiltInPacks } from '@product/puzzle-catalogue-server/seed-built-in-packs';
import {
  type BuiltInPacks,
  createBuiltInAnswers,
} from '@product/puzzle-import-shared/built-in-answers';

const puzzle = (id: string, stones: number) => ({
  id,
  title: `Puzzle ${id}`,
  description: `Take ${stones}.`,
  difficulty: 'Easy',
  definition: `pile:${stones}:white`,
  witness: ['take1'],
});

const BUILT_IN: Readonly<Record<string, BuiltInPacks>> = {
  pile: {
    rulesVersion: 2,
    packs: [
      {
        id: 'zeta',
        title: 'Zeta',
        description: 'First.',
        puzzles: [puzzle('z2', 2), puzzle('z1', 3)],
      },
      {
        id: 'alpha',
        title: 'Alpha',
        description: 'Second.',
        puzzles: [puzzle('a1', 1)],
      },
    ],
  },
  'pile-relay': {
    rulesVersion: 1,
    packs: [
      { id: 'solo', title: 'Solo', description: '', puzzles: [puzzle('s', 4)] },
    ],
  },
};

const REGISTRY = Object.fromEntries(
  CONTENT_QUERIES.map((query) => [query.name, query])
);

async function openServer() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...CONTENT_TABLES, syncEngineTopicSeq])
  );
  await new SeedBuiltInPacks(db, {
    clock: { now: () => Date.UTC(2026, 5, 1) },
    logger: createNoopLogger(),
    pubsub: null,
  }).run(
    Object.entries(BUILT_IN).map(([gameId, built]) => ({ gameId, ...built }))
  );
  return {
    answer: (question: ReleasedQuestion) =>
      answerForEveryone(
        { db, registry: REGISTRY, now: () => new Date(0) },
        question
      ),
    close: () => db.disconnect(),
  };
}

const editionsOf = (gameId: string) => {
  const built = BUILT_IN[gameId];
  if (built === undefined) throw new Error(`no packs for ${gameId}`);
  return builtInEditions(gameId, built, built.packs).revisions;
};
const revisionIds = Object.keys(BUILT_IN).flatMap((gameId) =>
  editionsOf(gameId).map((revision) => revision.id)
);
const packIds = Object.keys(BUILT_IN).flatMap((gameId) =>
  editionsOf(gameId).flatMap(({ id, kind }) => (kind === 'pack' ? [id] : []))
);

const platformPacks = (gameId: string): ReleasedQuestion => ({
  name: 'puzzleContentPlatformPacks',
  params: { gameId },
});
const editions = (ids: readonly string[]): ReleasedQuestion => ({
  name: 'puzzleContentEditions',
  params: { ids },
});
const packItems = (revisionId: string): ReleasedQuestion => ({
  name: 'puzzleContentPackItems',
  params: { revisionId },
});

function withoutSavedTimes(
  tables: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>
) {
  return Object.fromEntries(
    Object.entries(tables).map(([table, rows]) => [
      table,
      rows.map(({ created_at, updated_at, ...row }) => {
        expect(Number.isNaN(Date.parse(String(created_at)))).toBe(false);
        expect(Number.isNaN(Date.parse(String(updated_at)))).toBe(false);
        return row;
      }),
    ])
  );
}

function tablesOf(response: QueryResponse) {
  if (response.status !== 'ok' || !('tables' in response))
    throw new Error(`expected rows, got ${response.status}`);
  return response.tables;
}

const answers = () =>
  createBuiltInAnswers((gameId) => Promise.resolve(BUILT_IN[gameId]));

test('the app answers for its built-in packs exactly as the server would', async () => {
  const server = await openServer();
  const app = answers();
  try {
    for (const question of [
      platformPacks('pile'),
      platformPacks('pile-relay'),
      platformPacks('game-without-packs'),
      editions(revisionIds),
      editions(revisionIds.toReversed().slice(0, 3)),
      ...revisionIds.map((id) => editions([id])),
      ...revisionIds.map(packItems),
    ]) {
      expect(await app.has(question)).toBe(true);
      const own = tablesOf(await app.answer(question));
      const theirs = (await server.answer(question)).tables;
      expect(withoutSavedTimes(own)).toEqual(withoutSavedTimes(theirs));
    }
  } finally {
    await server.close();
  }
});

test('the app leaves everything else to the server', async () => {
  const app = answers();
  const [known = ''] = packIds;
  for (const question of [
    editions([known, 'someone-elses-edition']),
    editions([`${known}-from-an-older-release`]),
    editions(['bundled:chess:none:0']),
    editions([]),
    packItems('someone-elses-edition'),
    { name: 'puzzleContentPublished', params: { gameId: 'pile' } },
  ]) {
    expect(await app.has(question)).toBe(false);
    await expect(app.answer(question)).rejects.toThrow('no released answer');
  }
  expect(app.covers('puzzleContentPublished')).toBe(false);
  expect(app.covers('puzzleContentEditions')).toBe(true);
});

test('an answer the device already holds is not given again', async () => {
  const app = answers();
  const question = platformPacks('pile');
  const first = await app.answer(question);
  if (first.status !== 'ok') throw new Error('expected rows');
  expect(await app.answer({ ...question, lastHash: first.hash })).toEqual({
    status: 'not_modified',
  });
});

test('packs that could not be loaded are loaded again when next asked', async () => {
  let attempts = 0;
  const app = createBuiltInAnswers(async (gameId) => {
    attempts += 1;
    if (attempts === 1) throw new TypeError('Failed to fetch');
    return BUILT_IN[gameId];
  });
  await expect(app.answer(platformPacks('pile'))).rejects.toThrow(
    'Failed to fetch'
  );
  expect(await app.has(platformPacks('pile'))).toBe(true);
  expect(await app.has(platformPacks('pile'))).toBe(true);
  expect(attempts).toBe(2);
});
