import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { removeTree } from '@platform/fs-server/remove-tree';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createReleasedAnswerFiles } from '@platform/sync-engine-results-shared/read-released-answers';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { RELEASED_QUESTIONS } from '@product/app-shell-shared/released-questions';
import { artifactDigest } from '@product/app-shell-vite-server/artifact-protection';
import { PUZZLE_TABLES } from '@product/game-puzzle-shared/puzzle-tables';
import { answersToRelease, installReleaseAnswers } from './release-answers';

const ADMINISTRATOR = '7e0f5a0c-6f0e-4b7e-9c55-3b1f7a1d2c3e';
const NOW = () => new Date(Date.UTC(2026, 11, 1));

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function openDatabase(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  cleanups.push(() => db.disconnect());
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...CLIENT_CONFIG_TABLES,
      ...PUZZLE_TABLES,
      syncEngineTopicSeq,
    ])
  );
  return db;
}

async function publishSettings(db: SqlClient): Promise<void> {
  const policy = JSON.stringify([
    { effect: 'allow', when: { accountId: [ADMINISTRATOR] } },
  ]);
  await db.run(sql`
    INSERT INTO client_config (id, value)
    VALUES ('google_enabled', 'true'), ('permission_policy', ${policy})`);
}

async function publishPuzzles(db: SqlClient): Promise<void> {
  for (let rating = 400; rating <= 2_800; rating += 100)
    await db.run(sql`
      INSERT INTO chess_puzzles (id, fen, moves, rating, popularity, nb_plays)
      VALUES (${`p${rating}`}, ${'8/8/8/8/8/8/8/K1k5 w - - 0 1'}, ${'a1a2'},
        ${rating}, ${95}, ${10_000})`);
}

function releaseFolder(): string {
  const dist = mkdtempSync(join(tmpdir(), 'release-answers-'));
  cleanups.push(() => removeTree(dist));
  return dist;
}

function visitSite(dist: string) {
  return createReleasedAnswerFiles({
    url: 'https://www.example.test/answers',
    queryNames: new Set(RELEASED_QUESTIONS.map(({ name }) => name)),
    fetch: async (url) =>
      new Response(readFileSync(join(dist, new URL(url).pathname))),
  });
}

test('a new device gets every shared answer from the files a release carries', async () => {
  const db = await openDatabase();
  await publishSettings(db);
  await publishPuzzles(db);
  const dist = releaseFolder();

  const files = installReleaseAnswers(await answersToRelease(db, NOW), dist);

  const site = visitSite(dist);
  let emptyBands = 0;
  for (const question of RELEASED_QUESTIONS) {
    expect(await site.has(question)).toBe(true);
    const { hash, tables } = await answerForEveryone(
      { db, registry: APP_QUERIES, now: NOW },
      question
    );
    const answer = await site.answer(question);
    expect(answer).toMatchObject({ status: 'ok', hash });
    expect(
      hashQueryTables('tables' in answer ? (answer.tables ?? {}) : {})
    ).toBe(hash);
    expect(await site.answer({ ...question, lastHash: hash })).toEqual({
      status: 'not_modified',
    });
    if (tables['chess_puzzles']?.length === 0) emptyBands += 1;
  }
  expect(emptyBands).toBeGreaterThan(0);
  for (const { path, sha256 } of files)
    expect(sha256).toBe(artifactDigest(readFileSync(join(dist, path))));
});

test('nobody can read from a release who may do what', async () => {
  const db = await openDatabase();
  await publishSettings(db);
  await publishPuzzles(db);

  const files = await answersToRelease(db, NOW);

  const text = files.map(({ bytes }) => new TextDecoder().decode(bytes));
  expect(text.join('\n')).toContain('permission_policy');
  expect(text.join('\n')).not.toContain(ADMINISTRATOR);
});

test('the puzzles of a catalogue are left for the server while there are none', async () => {
  const db = await openDatabase();
  await publishSettings(db);
  const dist = releaseFolder();
  installReleaseAnswers(await answersToRelease(db, NOW), dist);

  const site = visitSite(dist);

  const answered = [];
  for (const question of RELEASED_QUESTIONS)
    if (await site.has(question)) answered.push(question.name);
  expect(answered).toEqual(['clientConfig']);
});
