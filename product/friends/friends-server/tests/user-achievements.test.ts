import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import sql from '@platform/sql-shared/sql';
import { runResultQuery } from '@platform/sync-engine-server/run-result-query';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userAchievementsRunner } from '@product/friends-server/user-achievements-runner';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const resultColumns = {
  white_id: 'text',
  black_id: 'text',
  red_id: 'text',
  blue_id: 'text',
  outcome: 'text',
  winners: 'text',
} as const;

const sessions = defineTable({
  domain: 'game',
  name: 'game_finished_sessions',
  columns: { ...resultColumns, game_id: 'text' },
});

const multiplayerGames = defineTable({
  domain: 'chess',
  name: 'chess_multiplayer_games',
  columns: {
    ...resultColumns,
    time_control: 'text',
    stakes: 'text',
    rematch_of: 'text',
    stand_ins: 'text',
    white_rating_diff: 'integer',
    black_rating_diff: 'integer',
    red_rating_diff: 'integer',
    blue_rating_diff: 'integer',
  },
});

const matchHistory = defineTable({
  domain: 'match_history',
  name: 'match_history',
  columns: {
    white_id: 'text',
    black_id: 'text',
    rematch_of: 'text',
    meta: 'integer',
    ratings: 'integer',
    payload: 'text',
  },
});

const matchHistoryExtraSeats = defineTable({
  domain: 'match_history',
  name: 'match_history_extra_seats',
  columns: {
    match_id: 'text',
    owner_id: 'text',
    seat: 'integer',
    ended_at: 'timestamp',
  },
});

async function world() {
  const db = await openConformanceDb([
    ...PROFILE_TABLES,
    ...FRIENDS_TABLES,
    ...BILLING_TABLES,
    multiplayerGames,
    sessions,
    matchHistory,
    matchHistoryExtraSeats,
  ]);
  await db.run(
    sql`INSERT INTO friends_friendships (id,user_low,user_high) VALUES ('pair','alice','bob')`
  );
  const read = (viewer: string, params: unknown = { userId: 'alice' }) =>
    runResultQuery(
      {
        db,
        nextCheckpoint: () => 'one',
        auth: {
          actorId: viewer,
          accountId: viewer,
          deviceId: 'device',
          isAnon: false,
          now: () => new Date('2026-12-30T12:00:00Z'),
        },
      },
      userAchievementsRunner,
      { params }
    );
  return { db, read, [Symbol.asyncDispose]: () => db.disconnect() };
}

const none = {
  played: [],
  won: [],
  inSpaces: [],
  drew: false,
  rematched: false,
  gainedRating: false,
  sharedWin: false,
};

test('a forged award is refused and unfinished, unscored, deleted, unrelated and stand-in games earn nothing', async () => {
  await using w = await world();
  expect(
    await w.read('alice', {
      userId: 'alice',
      won: ['chess'],
      gainedRating: true,
    })
  ).toEqual({ status: 'denied' });
  await w.db.run(sql`INSERT INTO chess_multiplayer_games
    (id,white_id,black_id,time_control,outcome,stand_ins,white_rating_diff)
    VALUES ('live','alice','bob','5+0','playing',NULL,20),
    ('stopped','alice','bob','5+0','aborted',NULL,20),
    ('bot','alice','bob','5+0','white','white',20),
    ('missing-game','alice','bob',NULL,'draw',NULL,20),
    ('observer','other','bob','5+0','white',NULL,20)`);
  await w.db.run(sql`INSERT INTO game_finished_sessions
    (id,game_id,white_id,black_id,outcome,deleted_at)
    VALUES ('early','chess','alice','bob','unscored',NULL),
    ('gone','chess','alice','bob','white','2026-12-20')`);
  expect(await w.read('alice')).toMatchObject({ result: { value: none } });
  expect(await w.read('bob')).toMatchObject({ result: { value: none } });
});

test('the player and a friend see the same facts across controls, spaces, shared wins and all seats', async () => {
  await using w = await world();
  await w.db.run(sql`INSERT INTO chess_multiplayer_games
    (id,white_id,black_id,red_id,blue_id,time_control,outcome,winners,rematch_of,blue_rating_diff,white_rating_diff)
    VALUES ('one','alice','bob',NULL,NULL,'5+0','black',NULL,NULL,NULL,-8),
    ('two','bob','alice',NULL,NULL,'3+0','black',NULL,'one',NULL,20),
    ('team','bob','carol','dan','alice','hearts/play','draw','white,blue',NULL,7,NULL)`);
  await w.db.run(sql`INSERT INTO game_finished_sessions
    (id,game_id,white_id,black_id,red_id,outcome)
    VALUES ('four','connect-four','alice','bob',NULL,'black'),
    ('space','hearts','bob','dan','alice','white')`);
  const facts = {
    played: ['chess', 'connect-four', 'hearts'],
    won: ['chess', 'hearts'],
    inSpaces: ['connect-four', 'hearts'],
    drew: false,
    rematched: true,
    gainedRating: true,
    sharedWin: true,
  };
  for (const viewer of ['alice', 'bob']) {
    expect(await w.read(viewer)).toMatchObject({ result: { value: facts } });
  }
  await w.db.run(sql`INSERT INTO chess_multiplayer_games (id,white_id,black_id,time_control,outcome)
    VALUES ('tie','alice','bob','connect-four/3+2','draw')`);
  expect(await w.read('alice')).toMatchObject({
    result: { value: { ...facts, drew: true } },
  });
});

test('a casual result, an opponent’s gain and repeated clocks never grant rating or game variety', async () => {
  await using w = await world();
  await w.db.run(sql`INSERT INTO chess_multiplayer_games
    (id,white_id,black_id,time_control,outcome,stakes,white_rating_diff,black_rating_diff)
    VALUES ('casual','alice','bob','5+0','white','casual',14,NULL),
    ('rated','bob','alice','1d','white','rated',9,-9)`);
  expect(await w.read('alice')).toMatchObject({
    result: { value: { ...none, played: ['chess'], won: ['chess'] } },
  });
});

test('strangers, blocked friends and friends without access to matches or stats cannot read achievements', async () => {
  await using w = await world();
  expect(await w.read('carol')).toEqual({ status: 'denied' });
  await w.db.run(
    sql`INSERT INTO profile_privacy_settings (id,owner_id,stats_visibility) VALUES ('privacy','alice','nobody')`
  );
  expect(await w.read('bob')).toEqual({ status: 'denied' });
  await w.db.run(
    sql`UPDATE profile_privacy_settings SET stats_visibility='everyone', matches_visibility='nobody'`
  );
  expect(await w.read('bob')).toEqual({ status: 'denied' });
  expect(await w.read('alice')).toMatchObject({ status: 'ok' });
  await w.db.run(
    sql`UPDATE profile_privacy_settings SET matches_visibility='everyone'`
  );
  await w.db.run(
    sql`INSERT INTO friends_blocks (id,blocker_id,blocked_id) VALUES ('block','bob','alice')`
  );
  expect(await w.read('bob')).toEqual({ status: 'denied' });
});
