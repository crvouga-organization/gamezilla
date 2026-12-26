import { expect, setDefaultTimeout, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import {
  BUILT_IN_PACK_LIMIT,
  puzzleContentBuiltInPacks,
  puzzleContentPublished,
} from '@product/game-puzzle-shared/content-queries';
import { PUBLISHED_PAGE_START } from '@product/game-puzzle-shared/content-query-scope';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import {
  discoverContent,
  readPuzzlePacksLibrary,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { SeedBuiltInPacks } from '@product/puzzle-catalogue-server/seed-built-in-packs';

setDefaultTimeout(60_000);

const puzzle = (id: string, definition: string, witness: string[]) => ({
  id,
  title: `Puzzle ${id}`,
  description: '',
  difficulty: 'Gentle',
  definition,
  witness,
});

function packs(first = 'pile:2:white'): readonly BundledPuzzlePack[] {
  return [
    {
      id: 'alpha',
      title: 'Alpha',
      description: 'First.',
      puzzles: [
        puzzle('a1', first, ['take2']),
        puzzle('a2', 'pile:3:white', ['take1', 'take2']),
      ],
    },
    {
      id: 'beta',
      title: 'Beta',
      description: 'Second.',
      puzzles: [puzzle('b1', 'pile:1:white', ['take1'])],
    },
  ];
}

const SET = (list: readonly BundledPuzzlePack[]) => [
  { gameId: 'pile', rulesVersion: 1, packs: list },
];

async function withDb(run: (db: SqlClient) => Promise<void>): Promise<void> {
  const db = SqlClientImplEmulatesSqlite.open();
  try {
    await db.connect();
    await reconcileSqliteSchema(
      db,
      registerTables([...CONTENT_TABLES, syncEngineTopicSeq])
    );
    await run(db);
  } finally {
    await db.disconnect();
  }
}

function seeder(db: SqlClient, at = 0) {
  return new SeedBuiltInPacks(db, {
    clock: { now: () => at },
    logger: createNoopLogger(),
    pubsub: null,
  });
}

async function counts(db: SqlClient): Promise<Record<string, number>> {
  const count = async (statement: Sql<{ n: number }>) =>
    Number((await db.query(statement))[0]?.n);
  return {
    puzzle_content_documents: await count(
      sql<{ n: number }>`SELECT COUNT(*) AS n FROM puzzle_content_documents`
    ),
    puzzle_content_revisions: await count(
      sql<{ n: number }>`SELECT COUNT(*) AS n FROM puzzle_content_revisions`
    ),
    puzzle_content_publications: await count(
      sql<{ n: number }>`SELECT COUNT(*) AS n FROM puzzle_content_publications`
    ),
    puzzle_content_pack_items: await count(
      sql<{ n: number }>`SELECT COUNT(*) AS n FROM puzzle_content_pack_items`
    ),
  };
}

const query = (db: SqlClient) => ({
  query: (q: Sql<unknown>) => db.query(sql<QueryRow>`${q}`),
});
const env = {
  actorId: 'bob',
  deviceId: 'bob-phone',
  accountId: null,
  isAnon: true,
  now: () => new Date(0),
  createId: () => 'unused',
};

test('the first run writes every document, revision, publication and pack item', async () => {
  await withDb(async (db) => {
    const list = packs();
    const editions = builtInEditions('pile', { rulesVersion: 1 }, list);
    const summary = await seeder(db).run(SET(list));
    expect(summary).toEqual([
      { gameId: 'pile', packs: 2, puzzles: 3, replaced: 0 },
    ]);
    expect(await counts(db)).toEqual({
      puzzle_content_documents: editions.documents.length,
      puzzle_content_revisions: editions.revisions.length,
      puzzle_content_publications: editions.documents.length,
      puzzle_content_pack_items: 3,
    });
    expect(editions.documents).toHaveLength(5);
  });
});

test('running again writes nothing', async () => {
  await withDb(async (db) => {
    await seeder(db).run(SET(packs()));
    const before = await counts(db);
    const stored = await db.query(
      sql<QueryRow>`SELECT id, updated_at FROM puzzle_content_documents ORDER BY id`
    );
    const summary = await seeder(db, 60_000).run(SET(packs()));
    expect(summary).toEqual([
      { gameId: 'pile', packs: 0, puzzles: 0, replaced: 0 },
    ]);
    expect(await counts(db)).toEqual(before);
    expect(
      await db.query(
        sql<QueryRow>`SELECT id, updated_at FROM puzzle_content_documents ORDER BY id`
      )
    ).toEqual(stored);
  });
});

test('a changed puzzle moves its head to the new revision and keeps the old one', async () => {
  await withDb(async (db) => {
    await seeder(db).run(SET(packs()));
    const old = builtInEditions('pile', { rulesVersion: 1 }, packs());
    const oldRevision = old.revisions.find(
      (r) => storedText(r.title) === 'Puzzle a1'
    );
    const oldPack = old.revisions.find((r) => storedText(r.title) === 'Alpha');
    const summary = await seeder(db, 60_000).run(SET(packs('pile:4:white')));

    expect(summary).toEqual([
      { gameId: 'pile', packs: 1, puzzles: 1, replaced: 2 },
    ]);
    const head = await db.query(sql<QueryRow>`
      SELECT d.published_revision_id AS head, d.publication_count AS count,
        r.edition AS edition, r.definition AS definition
      FROM puzzle_content_documents d
      JOIN puzzle_content_revisions r ON r.id = d.published_revision_id
      WHERE d.id = ${'bundled:pile:a1'}`);
    expect(head).toHaveLength(1);
    expect(head[0]?.['head']).not.toBe(oldRevision?.id);
    expect(head[0]?.['count']).toBe(2);
    expect(head[0]?.['edition']).toBe(2);
    expect(head[0]?.['definition']).toBe('pile:4:white');
    const kept = await db.query(
      sql<QueryRow>`SELECT id FROM puzzle_content_revisions WHERE id IN (${oldRevision?.id}, ${oldPack?.id})`
    );
    expect(kept).toHaveLength(2);
    const publication = await db.query(
      sql<QueryRow>`SELECT published_revision_id FROM puzzle_content_publications WHERE id = ${'bundled:pile:a1'}`
    );
    expect(publication[0]?.['published_revision_id']).toBe(head[0]?.['head']);
  });
});

test('the built-in packs query returns the packs in catalog order with their revisions', async () => {
  await withDb(async (db) => {
    await seeder(db).run(SET(packs()));
    const result = await puzzleContentBuiltInPacks.run(
      { db: query(db), env },
      { gameId: 'pile' }
    );
    const publications = result['puzzle_content_publications'] ?? [];
    expect(publications.map((row) => row['id'])).toEqual([
      'bundled:pile:alpha',
      'bundled:pile:beta',
    ]);
    const revisions = result['puzzle_content_revisions'] ?? [];
    expect(revisions.map((row) => row['id']).sort()).toEqual(
      publications.map((row) => String(row['published_revision_id'])).sort()
    );
    expect(revisions.every((row) => row['kind'] === 'pack')).toBe(true);
    const other = await puzzleContentBuiltInPacks.run(
      { db: query(db), env },
      { gameId: 'unrelated' }
    );
    expect(other['puzzle_content_publications']).toEqual([]);
  });
});

test('a pack appended later lists after the packs already published', async () => {
  await withDb(async (db) => {
    const [alpha, beta] = packs();
    if (alpha === undefined || beta === undefined) throw new Error('packs');
    await seeder(db).run(SET([alpha]));
    await seeder(db, 60_000).run(SET([alpha, beta]));
    const result = await puzzleContentBuiltInPacks.run(
      { db: query(db), env },
      { gameId: 'pile' }
    );
    expect(
      (result['puzzle_content_publications'] ?? []).map((row) => row['id'])
    ).toEqual(['bundled:pile:alpha', 'bundled:pile:beta']);
  });
});

test('Browse does not list the built-in packs', async () => {
  await withDb(async (db) => {
    await seeder(db).run(SET(packs()));
    const at = '2026-10-23T00:00:00.000Z';
    await db.run(sql`INSERT INTO puzzle_content_publications
      (id, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, created_at, updated_at, deleted_at)
      VALUES (${'mine'}, ${'alice'}, ${'pile'}, ${'puzzle'}, ${'mine-1'}, ${1}, ${'published'}, ${at}, ${at}, ${at}, ${null})`);
    const result = await puzzleContentPublished.run(
      { db: query(db), env },
      { gameId: 'pile', ...PUBLISHED_PAGE_START }
    );
    expect(
      (result['puzzle_content_publications'] ?? []).map((row) => row['id'])
    ).toEqual(['mine']);
  });
});

test('reordering unchanged packs updates published_at without bumping publication_count', async () => {
  await withDb(async (db) => {
    const [alpha, beta] = packs();
    if (alpha === undefined || beta === undefined) throw new Error('packs');
    await seeder(db).run(SET([alpha, beta]));
    await seeder(db, 60_000).run(SET([beta, alpha]));
    const result = await puzzleContentBuiltInPacks.run(
      { db: query(db), env },
      { gameId: 'pile' }
    );
    expect(
      (result['puzzle_content_publications'] ?? []).map((row) => row['id'])
    ).toEqual(['bundled:pile:beta', 'bundled:pile:alpha']);
    const docs = await db.query(
      sql<QueryRow>`SELECT id, publication_count FROM puzzle_content_documents WHERE kind = 'pack' ORDER BY id`
    );
    expect(docs.map((d) => [d['id'], Number(d['publication_count'])])).toEqual([
      ['bundled:pile:alpha', 1],
      ['bundled:pile:beta', 1],
    ]);
    const pubsBefore = await db.query(
      sql<QueryRow>`SELECT id, updated_at FROM puzzle_content_publications ORDER BY id`
    );
    await seeder(db, 120_000).run(SET([beta, alpha]));
    const pubsAfter = await db.query(
      sql<QueryRow>`SELECT id, updated_at FROM puzzle_content_publications ORDER BY id`
    );
    expect(pubsAfter).toEqual(pubsBefore);
  });
});

test('more packs than a library lists are refused before anything is written', async () => {
  await withDb(async (db) => {
    const [alpha] = packs();
    if (alpha === undefined) throw new Error('packs');
    const many = Array.from(
      { length: BUILT_IN_PACK_LIMIT + 1 },
      (_, index) => ({ ...alpha, id: `pack-${String(index)}` })
    );
    await expect(seeder(db).run(SET(many))).rejects.toThrow(
      `exceed the ${String(BUILT_IN_PACK_LIMIT)}`
    );
    expect(Object.values(await counts(db)).every((n) => n === 0)).toBe(true);
  });
});

test('obsolete bundled packs absent from the catalog are withdrawn and republished if restored', async () => {
  await withDb(async (db) => {
    const [alpha, beta] = packs();
    if (alpha === undefined || beta === undefined) throw new Error('packs');
    await seeder(db).run(SET([alpha, beta]));
    await seeder(db, 60_000).run(SET([alpha]));
    const active = await puzzleContentBuiltInPacks.run(
      { db: query(db), env },
      { gameId: 'pile' }
    );
    expect(
      (active['puzzle_content_publications'] ?? []).map((row) => ({
        id: row['id'],
        status: row['status'],
      }))
    ).toEqual([
      { id: 'bundled:pile:alpha', status: 'published' },
      { id: 'bundled:pile:beta', status: 'withdrawn' },
    ]);
    const discoveredAfterRetire = discoverContent(
      await readPuzzlePacksLibrary(db),
      'pile'
    ).map((rev) => rev.document_id);
    expect(discoveredAfterRetire).toContain('bundled:pile:alpha');
    expect(discoveredAfterRetire).not.toContain('bundled:pile:beta');
    const retired = await db.query(
      sql<QueryRow>`SELECT status FROM puzzle_content_documents WHERE id = ${'bundled:pile:beta'}`
    );
    expect(retired[0]?.['status']).toBe('withdrawn');

    await seeder(db, 120_000).run(SET([alpha, beta]));
    const restored = await puzzleContentBuiltInPacks.run(
      { db: query(db), env },
      { gameId: 'pile' }
    );
    expect(
      (restored['puzzle_content_publications'] ?? []).map((row) => ({
        id: row['id'],
        status: row['status'],
      }))
    ).toEqual([
      { id: 'bundled:pile:alpha', status: 'published' },
      { id: 'bundled:pile:beta', status: 'published' },
    ]);
    const discoveredAfterRestore = discoverContent(
      await readPuzzlePacksLibrary(db),
      'pile'
    ).map((rev) => rev.document_id);
    expect(discoveredAfterRestore).toContain('bundled:pile:beta');
  });
});
