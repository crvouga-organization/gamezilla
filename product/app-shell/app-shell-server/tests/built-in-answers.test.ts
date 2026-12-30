import { expect, setDefaultTimeout, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import { seedBuiltInPacks } from '@product/app-shell-server/seed-built-in-packs';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { loadBuiltInPacks } from '@product/game-plugins-shared/load-built-in-packs';
import { CONTENT_PAGE_SIZE } from '@product/game-puzzle-shared/content-query-scope';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import { createBuiltInAnswers } from '@product/puzzle-import-shared/built-in-answers';

setDefaultTimeout(60_000);

type Rows = readonly Readonly<Record<string, unknown>>[];

function puzzlesIn(pack: Rows[number]): readonly string[] {
  const items = decodePackDefinition(String(pack['definition']))?.items ?? [];
  return items.flatMap(({ revisionId }) =>
    revisionId === null ? [] : [revisionId]
  );
}

function pagesOf(ids: readonly string[]): readonly (readonly string[])[] {
  const pages = Map.groupBy(ids, (_id, at) =>
    Math.floor(at / CONTENT_PAGE_SIZE)
  );
  return [...pages.values()];
}

const savedAt = (key: string): boolean =>
  key === 'created_at' || key === 'updated_at';

function comparable(tables: Readonly<Record<string, Rows>>) {
  return JSON.parse(
    JSON.stringify(tables, (key, value: unknown) =>
      savedAt(key) ? typeof value : value
    )
  );
}

test('every pack of a release reads the same from the app and the database', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...CONTENT_TABLES, syncEngineTopicSeq])
    );
    await seedBuiltInPacks({
      sqlClient: db,
      logger: createNoopLogger(),
      clock: { now: () => Date.UTC(2026, 11, 1) },
    });
    const app = createBuiltInAnswers(loadBuiltInPacks);
    const read = async (
      name: string,
      params: Readonly<Record<string, unknown>>
    ) => {
      const own = await app.answer({ name, params });
      if (own.status !== 'ok' || !('tables' in own))
        throw new Error(`${name}: expected rows`);
      const theirs = await answerForEveryone(
        { db, registry: APP_QUERIES, now: () => new Date(0) },
        { name, params }
      );
      expect(comparable(own.tables)).toEqual(comparable(theirs.tables));
      return own.tables;
    };

    const packs: Rows[number][] = [];
    for (const { id: gameId } of GAME_DEFINITIONS) {
      const listed = await read('puzzleContentPlatformPacks', { gameId });
      packs.push(...(listed['puzzle_content_revisions'] ?? []));
    }
    let puzzles = 0;
    for (const pack of packs) {
      await read('puzzleContentPackItems', { revisionId: pack['id'] });
      const ids = puzzlesIn(pack);
      puzzles += ids.length;
      for (const page of pagesOf(ids))
        await read('puzzleContentEditions', { ids: page });
    }
    expect(puzzles).toBeGreaterThan(1_000);
  } finally {
    await db.disconnect();
  }
});
