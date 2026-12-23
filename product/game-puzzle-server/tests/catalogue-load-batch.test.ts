import { expect, test } from 'bun:test';
import { PUZZLE_CATALOGUE_SUB } from '@product/game-puzzle-catalogue-shared/catalogue-load-sub';
import { loadCataloguePart } from '@product/game-puzzle-server/catalogue-load-batch';
import { GAME_PUZZLE_SUB } from '@product/game-puzzle-shared/sub';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { PILE_GAMES, PILE_OFFER, pileCsv } from './pile-catalogue-game';

async function database() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...GAME_PUZZLE_SUB.tables, ...PUZZLE_CATALOGUE_SUB.tables])
  );
  let id = 0;
  const wrapped = wrapMutationDb(db, {
    actorId: 'manager',
    deviceId: 'device',
    accountId: 'manager',
    isAnon: false,
    now: () => new Date('2026-10-14T12:00:00Z'),
    createId: () => `id-${++id}`,
  });
  const load = (csv: string) =>
    loadCataloguePart(wrapped.tx, {
      games: PILE_GAMES,
      offer: PILE_OFFER,
      csv,
    });
  return { db, tx: wrapped.tx, load };
}

test('refreshes a puzzle by id and skips duplicate positions and broken records', async () => {
  const { db, tx, load } = await database();
  try {
    expect(await load(pileCsv('one,pile:7:black,take1,1200,'))).toMatchObject({
      inserted: 1,
      updated: 0,
    });
    expect(await load(pileCsv('one,pile:7:black,take1,1300,'))).toMatchObject({
      inserted: 0,
      updated: 1,
    });
    expect(
      await load(pileCsv('another,pile:7:black,take1,1400,'))
    ).toMatchObject({ duplicates: 1 });
    expect(
      await load(pileCsv('broken,pile:5:black,take1 bad,1400,'))
    ).toMatchObject({ rejected: 1 });
    expect(
      await load(pileCsv('stranger,chess:5:black,take1,1400,'))
    ).toMatchObject({ rejected: 1 });
    expect(
      await db.query(
        sql<{
          id: string;
          rating: number;
        }>`SELECT id, rating FROM chess_puzzles`
      )
    ).toEqual([{ id: 'pile/one', rating: 1300 }]);
    await tx.run(
      sql`UPDATE chess_puzzles SET deleted_at = ${'2026-10-14T13:00:00Z'} WHERE id = 'pile/one'`
    );
    expect(await load(pileCsv('one,pile:7:black,take1,1500,'))).toMatchObject({
      duplicates: 1,
      updated: 0,
    });
  } finally {
    await db.disconnect();
  }
});

test('a part that is not the game file never partially applies', async () => {
  const { db, load } = await database();
  try {
    await expect(
      load(`${pileCsv('one,pile:7:black,take1,1200,')}bad,column,count`)
    ).rejects.toThrow();
    await expect(load('Other,Header\nx,y\n')).rejects.toThrow(
      'Choose a pile file CSV with its original header.'
    );
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM chess_puzzles`)
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('a puzzle is stored through the catalogue exactly as the game read it', async () => {
  const { db, load } = await database();
  try {
    await load(
      pileCsv('ab12,pile:7:black,take1 take2,1500,https://pile.example/7')
    );
    expect(
      await db.query(sql<Record<string, unknown>>`
        SELECT id, fen, moves, rating, themes, game_url, opening_tags
        FROM chess_puzzles
      `)
    ).toEqual([
      {
        id: 'pile/ab12',
        fen: 'pile:7:black',
        moves: 'take1 take2',
        rating: 1500,
        themes: '["endgame"]',
        game_url: 'https://pile.example/7',
        opening_tags: '[]',
      },
    ]);
  } finally {
    await db.disconnect();
  }
});
