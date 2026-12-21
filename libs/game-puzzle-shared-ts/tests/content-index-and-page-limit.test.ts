import { expect, test } from 'bun:test';
import { PLATFORM_PACK_LIMIT } from '@libs/game-puzzle-shared-ts/content-queries';
import { CONTENT_PAGE_SIZE } from '@libs/game-puzzle-shared-ts/content-query-scope';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import type { ContentFixture } from './content-fixture';
import {
  contentQueryRunner,
  insertRows,
  seedLargeContentCatalogue,
  withContentQueryFixture,
} from './content-query-fixture';

const PACK_STAMP = '2026-01-01T00:00:00.000Z';

async function seedPlatformPackPublications(
  fixture: ContentFixture,
  packIds: readonly string[]
): Promise<void> {
  await insertRows(
    fixture,
    packIds.map((id) => [
      id,
      'bundled',
      'pile',
      'pack',
      `${id}-edition`,
      1,
      'published',
      PACK_STAMP,
      PACK_STAMP,
      PACK_STAMP,
      null,
    ]),
    (chunk) => sql`
      INSERT INTO puzzle_content_publications (
        id, owner_id, game_id, kind, published_revision_id, publication_count,
        status, published_at, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9], row[10]]))}
    `
  );
}

test('puzzleContentPublished and puzzleContentPlatformPacks cap publications inside pubs CTE before joining revisions', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedLargeContentCatalogue(fixture);
    const packIds = Array.from(
      { length: PLATFORM_PACK_LIMIT + 10 },
      (_, i) => `pack-${String(i).padStart(4, '0')}`
    );
    await seedPlatformPackPublications(fixture, packIds);

    const statements: string[] = [];
    const baseQuery = fixture.db.query.bind(fixture.db);
    fixture.db.query = (statement) => {
      statements.push(statement.sql);
      return baseQuery(statement);
    };

    const { run, reads } = contentQueryRunner(fixture);
    expect(
      (await run('puzzleContentPublished', { gameId: 'pile' })).status
    ).toBe('ok');
    expect(Math.max(...reads)).toBe(CONTENT_PAGE_SIZE);
    const pubSql = statements.find((s) =>
      s.includes('puzzle_content_publications')
    );
    expect(pubSql).toBeDefined();
    expect(pubSql).toMatch(
      /WITH\s+pubs\s+AS\s*\([\s\S]*published_at\s*<=[\s\S]*ORDER BY\s+published_at\s+DESC,\s*id\s+DESC\s+LIMIT/i
    );

    reads.length = 0;
    statements.length = 0;
    expect(
      (await run('puzzleContentPlatformPacks', { gameId: 'pile' })).status
    ).toBe('ok');
    expect(Math.max(...reads)).toBe(PLATFORM_PACK_LIMIT);
    const packSql = statements.find((s) =>
      s.includes('puzzle_content_publications')
    );
    expect(packSql).toBeDefined();
    expect(packSql).toMatch(
      /WITH\s+pubs\s+AS\s*\([\s\S]*ORDER BY\s+published_at\s+ASC\s+NULLS\s+FIRST,\s*id\s+ASC\s+LIMIT/i
    );
  });
});

async function seedPackItems(
  fixture: ContentFixture,
  rows: readonly (readonly [string, string, string, number])[]
): Promise<void> {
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

test('puzzleContentPackItems resolves published packs in a CTE before joining pack items', async () => {
  await withContentQueryFixture(async (fixture) => {
    await seedLargeContentCatalogue(fixture);
    await seedPackItems(fixture, [
      ['item-2', 'p0001-edition', 'puzzle-2', 2],
      ['item-0', 'p0001-edition', 'puzzle-0', 0],
      ['item-1', 'p0001-edition', 'puzzle-1', 1],
    ]);

    const statements: string[] = [];
    const baseQuery = fixture.db.query.bind(fixture.db);
    fixture.db.query = (statement) => {
      statements.push(statement.sql);
      return baseQuery(statement);
    };

    const { run } = contentQueryRunner(fixture);
    const result = await run('puzzleContentPackItems', {
      revisionId: 'p0001-edition',
    });
    expect(result.status).toBe('ok');
    expect(result.status === 'ok' && 'tables' in result).toBe(true);
    if (result.status === 'ok' && 'tables' in result) {
      const items = result.tables['puzzle_content_pack_items'] ?? [];
      expect(items.map((row) => row['id'])).toEqual([
        'item-0',
        'item-1',
        'item-2',
      ]);
    }
    const itemsSql = statements.find((s) =>
      s.includes('puzzle_content_pack_items')
    );
    expect(itemsSql).toBeDefined();
    expect(itemsSql).toMatch(
      /WITH\s+published_packs\s+AS\s*\([\s\S]*GROUP BY\s+r\.id[\s\S]*\)\s*SELECT\s+i\.\*[\s\S]*FROM\s+published_packs/i
    );
  });
});
