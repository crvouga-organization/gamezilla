import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { retypeSql } from '@platform/sql-shared/sql';
import { changesBehindReader } from '@platform/sync-engine-server/bookmarked-query';
import {
  type RunQueryDeps,
  runQuery,
} from '@platform/sync-engine-server/run-query';
import {
  NO_BOOKMARK_YET,
  readBookmarkToken,
  tokenNaming,
} from '@platform/sync-engine-shared/bookmark';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineTopicSeq } from '@platform/sync-engine-shared/tables';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const DAILY = 'daily-game';
const LATER = ['later-1', 'later-2', 'later-3', 'later-4'];
const LONG_FINISHED = 'long-finished';
const STRANGERS = 'of-strangers';

const on = (day: number) => new Date(Date.UTC(2026, 9, day)).toISOString();

const ALICE = {
  actorId: 'alice',
  deviceId: 'device',
  accountId: 'alice',
  isAnon: false,
  now: () => new Date(on(20)),
};

async function play(db: SqlClient, id: string, day: number, outcome: string) {
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, outcome, created_at)
    VALUES (${id}, 'alice', 'bob', ${outcome}, ${on(day)})`);
  await db.run(sql`INSERT INTO chess_multiplayer_setups
    (id, owner_id, game_id, side, setup, created_at)
    VALUES (${`setup-${id}`}, 'alice', ${id}, 'white', 'hidden', ${on(day)})`);
  await db.run(sql`INSERT INTO chess_multiplayer_hands
    (id, owner_id, game_id, side, hand, created_at)
    VALUES (${`hand-${id}`}, 'alice', ${id}, 'white', 'abc', ${on(day)})`);
}

async function openHistory() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    syncEngineTopicSeq,
  ]);
  await db.run(sql`INSERT INTO profile (id, username, username_norm)
    VALUES ('alice', 'alice', 'alice'), ('bob', 'bob', 'bob')`);
  await play(db, LONG_FINISHED, 1, 'black');
  await play(db, DAILY, 2, 'ongoing');
  for (const [index, id] of LATER.entries())
    await play(db, id, 10 + index, 'draw');
  return Object.assign(db, { [Symbol.asyncDispose]: () => db.disconnect() });
}

async function ask(db: SqlClient, bookmark = NO_BOOKMARK_YET) {
  const deps: RunQueryDeps = {
    db,
    registry: queryRegistry([multiplayerSessionQuery]),
    auth: ALICE,
    nextCheckpoint: () => '1',
    changesBehindBookmarks: changesBehindReader(db, ALICE.actorId),
  };
  const answer = await runQuery(deps, {
    name: multiplayerSessionQuery.name,
    params: {},
    bookmark,
  });
  if (answer.status !== 'ok' || !('tables' in answer))
    throw new Error(`the match list was not answered: ${answer.status}`);
  const rows = (table: string): readonly QueryRow[] =>
    answer.tables[table] ?? [];
  return {
    bookmark: answer.bookmark,
    games: new Map(
      rows('chess_multiplayer_games').map((row) => [row['id'], row['outcome']])
    ),
    setups: rows('chess_multiplayer_setups').map((row) => row['game_id']),
    hands: rows('chess_multiplayer_hands').map((row) => row['game_id']),
  };
}

async function bookmarkNaming(db: SqlClient, ...running: readonly string[]) {
  const { bookmark = '' } = await ask(db);
  expect(readBookmarkToken(bookmark)).not.toBeNull();
  const naming = tokenNaming(bookmark, running);
  if (naming === undefined) throw new Error('the bookmark cannot name games');
  return naming;
}

const finish = (db: SqlClient, id: string) =>
  db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'white'
    WHERE id = ${id}`);

test('a list asked for in full holds every match', async () => {
  await using db = await openHistory();
  const all = [LONG_FINISHED, DAILY, ...LATER].sort();
  const { games, hands, setups } = await ask(db);
  expect([...games.keys()].sort()).toEqual(all);
  expect([...setups].sort()).toEqual(all);
  expect([...hands].sort()).toEqual(all);
});

test('a match that ran for weeks still tells how it ended, after newer ones finished', async () => {
  await using db = await openHistory();
  const held = await bookmarkNaming(db, DAILY);
  await finish(db, DAILY);
  const { games, hands, setups } = await ask(db, held);
  expect(games.get(DAILY)).toBe('white');
  expect(setups).toContain(DAILY);
  expect(hands).toContain(DAILY);
});

test('the phone names every match it still believes to be running', async () => {
  await using db = await openHistory();
  const running = () =>
    multiplayerSessionQuery.bookmark?.open(
      {
        db: { query: (statement) => db.query(retypeSql<QueryRow>(statement)) },
        env: ALICE,
      },
      {}
    );
  expect(await running()).toEqual([DAILY]);
  await finish(db, DAILY);
  expect(await running()).toEqual([]);
});

test('naming the match of strangers tells nothing about it', async () => {
  await using db = await openHistory();
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, outcome, created_at)
    VALUES (${STRANGERS}, 'yan', 'zoe', 'ongoing', ${on(3)})`);
  await db.run(sql`INSERT INTO chess_multiplayer_setups
    (id, owner_id, game_id, side, setup, created_at)
    VALUES ('hidden-setup', 'yan', ${STRANGERS}, 'white', 'hidden', ${on(3)})`);
  const held = await bookmarkNaming(db, DAILY, STRANGERS);
  const { games, setups } = await ask(db, held);
  expect(games.has(DAILY)).toBe(true);
  expect(games.has(STRANGERS)).toBe(false);
  expect(setups).not.toContain(STRANGERS);
});

test('what an opponent hides in a shared match stays hidden', async () => {
  await using db = await openHistory();
  await db.run(sql`INSERT INTO chess_multiplayer_setups
    (id, owner_id, game_id, side, setup, created_at)
    VALUES ('bobs-setup', 'bob', ${DAILY}, 'black', 'hidden', ${on(2)})`);
  const whole = await ask(db);
  const { setups } = await ask(db, await bookmarkNaming(db, DAILY));
  const inDaily = (told: readonly unknown[]) =>
    told.filter((game) => game === DAILY);
  expect(inDaily(whole.setups)).toHaveLength(1);
  expect(inDaily(setups)).toHaveLength(1);
});

test('matches finished long ago stay behind the bookmark', async () => {
  await using db = await openHistory();
  const { games, hands, setups } = await ask(
    db,
    await bookmarkNaming(db, DAILY)
  );
  const told = [DAILY, ...LATER.slice(3)].sort();
  expect([...games.keys()].sort()).toEqual(told);
  expect([...setups].sort()).toEqual(told);
  expect([...hands].sort()).toEqual(told);
});

test('a finished match behind the bookmark with an active rematch offer stays open', async () => {
  await using db = await openHistory();
  await db.run(sql`UPDATE chess_multiplayer_games
    SET rematch_offer_by = 'bob'
    WHERE id = ${LONG_FINISHED}`);
  const open = await multiplayerSessionQuery.bookmark?.open(
    {
      db: { query: (statement) => db.query(retypeSql<QueryRow>(statement)) },
      env: ALICE,
    },
    {}
  );
  expect(open).toEqual([DAILY, LONG_FINISHED]);
  const held = await bookmarkNaming(db, ...(open ?? []));
  const { games, hands, setups } = await ask(db, held);
  expect(games.get(LONG_FINISHED)).toBe('black');
  expect(setups).toContain(LONG_FINISHED);
  expect(hands).toContain(LONG_FINISHED);
});

test('a match that starts later is told', async () => {
  await using db = await openHistory();
  const held = await bookmarkNaming(db, DAILY);
  await play(db, 'new-game', 19, 'ongoing');
  const { games, hands, setups } = await ask(db, held);
  expect(games.get('new-game')).toBe('ongoing');
  expect(setups).toContain('new-game');
  expect(hands).toContain('new-game');
});
