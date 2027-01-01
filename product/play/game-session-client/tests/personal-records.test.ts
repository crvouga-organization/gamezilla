import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { findGames } from '@product/game-session-client/personal-history';
import { personalPositionQuery } from '@product/game-session-client/personal-position';
import {
  type HistoryCatalog,
  personalRecords,
  personalRecordsIndex,
} from '@product/game-session-client/personal-records';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';

const owner = 'alice';
const played = {
  ...newGameSession({ id: 'local', creator: owner, position: 'start' }),
  status: 'completed',
  outcome: 'black wins on time',
  black: { kind: 'person', person: 'bob' },
  minutes: 5,
  increment: 3,
  endedAt: 2000,
};
const catalog: HistoryCatalog = {
  standard: 'board',
  title: (id) => id,
  opening: (moves) =>
    typeof moves === 'string' ? 'Italian Game' : 'French Defense',
  variant: (position) => (position === 'shuffled' ? 'Shuffled' : undefined),
};
const shuffled = { ...played, fen: 'shuffled' };

test('a draw agreed after someone left counts as a loss only for that player', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id,white_id,black_id,red_id,blue_id,outcome,reason,stand_ins,time_control,updated_at)
      VALUES ('1','bob','carol','alice','dan','draw','agreement','red','cards/play','2026-04-22T11:00:00Z')`);
    const read = personalRecordsIndex(owner, catalog);
    const left = read(await db.query(personalRecords(owner)));
    expect(left.total).toMatchObject({ played: 1, lost: 1, draw: 0 });
    expect(left.groups.game.get('cards')?.lost).toBe(1);
    expect(findGames(left, 'draw', new Map())).toHaveLength(0);
    const bob = personalRecordsIndex('bob', catalog);
    const stayed = bob(await db.query(personalRecords('bob')));
    expect(stayed.total).toMatchObject({ played: 1, lost: 0, draw: 1 });
    await db.run(
      sql`UPDATE chess_multiplayer_games SET stand_ins = NULL, seat_changes = 2`
    );
    expect(read(await db.query(personalRecords(owner))).total).toMatchObject({
      played: 1,
      lost: 0,
      draw: 1,
    });
  } finally {
    await db.disconnect();
  }
});

test('a variant game is named and searchable, and never given a standard opening', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  await db.run(sql`INSERT INTO game_finished_sessions
      (id,game_id,white_id,black_id,red_id,outcome,winners,record,ended_at)
      VALUES ('1','board','alice','bob',NULL,'black',NULL,${JSON.stringify(shuffled)},'2026-04-21T11:00:00Z'),
      ('2','board','alice','bob',NULL,'black',NULL,${JSON.stringify(played)},'2026-04-20T11:00:00Z')`);
  const rows = await db.query(personalRecords(owner));
  const view = personalRecordsIndex(owner, catalog)(rows);
  expect(view.rows[0]).toMatchObject({ game: 'board', variant: 'Shuffled' });
  expect(view.rows[0]?.opening).toBeUndefined();
  expect(view.rows[1]).toMatchObject({ opening: 'French Defense' });
  expect(view.rows[1]?.variant).toBeUndefined();
  expect(view.groups.opening.get('French Defense')?.played).toBe(1);
  expect(findGames(view, 'shuffled', new Map())).toEqual(view.rows.slice(0, 1));
});

test('personal history keeps every result but only plots explicitly rated games', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  try {
    const read = personalRecordsIndex(owner, {
      ...catalog,
      opening: () => null,
    });
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id,white_id,black_id,outcome,time_control,white_rating,white_rating_diff,updated_at,stakes)
      VALUES ('1','alice','bob','white','3+2','1500',6,'2026-04-22T11:00:00Z','rated')`);
    for (const stakes of ['rated', 'casual', null, 'RATED']) {
      await db.run(
        sql`UPDATE chess_multiplayer_games SET stakes = ${stakes} WHERE id = '1'`
      );
      const view = read(await db.query(personalRecords(owner)));
      expect(view.total.won).toBe(1);
      expect(view.rows[0]?.rating?.delta).toBe(
        stakes === 'rated' ? 6 : undefined
      );
      expect(view.groups.pool.size).toBe(stakes === 'rated' ? 1 : 0);
    }
  } finally {
    await db.disconnect();
  }
});

test('owner-only local history joins a friend across games and reconciles erased rows', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);

  const read = personalRecordsIndex(owner, catalog);
  await db.run(sql`INSERT INTO chess_multiplayer_games
      (id,white_id,black_id,outcome,reason,time_control,white_rating,black_rating,black_rating_diff,pgn,updated_at)
      VALUES ('1','bob','alice','white','timeout','3+2','1750','1500?',-6,'1. e4 e5 2. Nf3','2026-04-22T11:00:00Z'),
      ('2','alice','bob','ongoing',NULL,'5+0',NULL,NULL,NULL,NULL,NULL),
      ('3','alice','bob','aborted',NULL,'5+0',NULL,NULL,NULL,NULL,NULL),
      ('4','eve','bob','draw',NULL,'5+0',NULL,NULL,NULL,NULL,NULL)`);
  await db.run(
    sql`UPDATE chess_multiplayer_games SET stakes = 'rated' WHERE id = '1'`
  );
  await db.run(sql`INSERT INTO game_finished_sessions
      (id,game_id,white_id,black_id,red_id,outcome,winners,record,ended_at)
      VALUES ('1','cards','bob','carol','alice','draw','black,red',NULL,'2026-04-21T11:00:00Z'),
      ('2','board','alice','bob',NULL,'black',NULL,${JSON.stringify(played)},'2026-04-20T11:00:00Z')`);
  const rows = await db.query(personalRecords(owner));
  const view = read(rows);
  expect(view.total).toEqual({
    played: 3,
    won: 1,
    lost: 2,
    draw: 0,
    flags: 2,
    imported: 0,
  });
  expect(view.rows[0]).toMatchObject({
    strength: 'stronger',
    clock: '3+2',
    opening: 'Italian Game',
    colour: 'black',
    rating: { start: 1500, delta: -6, pool: 'board · blitz' },
  });
  expect(view.rows[2]).toMatchObject({
    clock: '5+3',
    opening: 'French Defense',
    colour: 'white',
  });
  expect(view.together.get('bob')?.get('cards')?.won).toBe(1);
  expect(view.together.get('bob')?.get('board')?.lost).toBe(2);
  expect(view.groups.people.get('carol')?.played).toBe(1);
  expect(read(await db.query(personalRecords(owner))).rows[0]).toBe(
    view.rows[0]
  );
  await db.run(
    sql`UPDATE chess_multiplayer_games SET deleted_at='erased' WHERE id='1'`
  );
  expect(read(await db.query(personalRecords(owner))).groups.pool.size).toBe(0);
  expect(await db.query(personalRecords('stranger'))).toHaveLength(0);
});

test('reopening reads only an unremoved finish where this player still has a seat', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id,white_id,black_id,outcome,fen)
      VALUES ('1','bob','alice','white','finished'),
             ('2','alice','bob','ongoing','live'),
             ('3','alice','bob','aborted','cancelled')`);
    const saved = JSON.stringify(played);
    await db.run(sql`INSERT INTO game_finished_sessions
      (id,game_id,white_id,black_id,outcome,record,ended_at)
      VALUES ('room:1','board','alice','bob','black',${saved},'2026-04-20T11:00:00Z')`);
    const read = (id: string, who = owner) =>
      db.query(personalPositionQuery(who, id));
    expect(await read('match:1')).toEqual([
      { side: 'black', fen: 'finished', record: null },
    ]);
    expect(await read('space:room:1')).toEqual([
      { side: 'white', fen: null, record: saved },
    ]);
    expect(await read('match:2')).toEqual([]);
    expect(await read('match:3')).toEqual([]);
    expect(await read('match:1', 'stranger')).toEqual([]);
    expect(await read('space:room:1', 'stranger')).toEqual([]);
    await db.run(sql`UPDATE chess_multiplayer_games SET deleted_at='erased'`);
    await db.run(sql`UPDATE game_finished_sessions SET deleted_at='erased'`);
    expect(await read('match:1')).toEqual([]);
    expect(await read('space:room:1')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
