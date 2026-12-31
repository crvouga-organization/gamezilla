import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { APP } from '@product/app-shell-shared/app-subs';
import { friendActivityRunner } from '@product/friends-server/friend-activity-runner';
import { recommendedFriendsRunner } from '@product/friends-server/recommended-friends-runner';
import { friendActivity } from '@product/friends-shared/friend-activity-query';
import { recommendedFriends } from '@product/friends-shared/recommended-friends-query';
import { openConformanceDb } from '@product/permissions-shared/world';
import { createOnlineSpaceHostsRunner } from '@product/spaces-server/online-space-hosts-runner';
import { onlineSpaceHosts } from '@product/spaces-shared/open-space-sessions-query';

const NOW = '2026-12-30T12:00:00.000Z';
const LAST = '2026-12-29T12:00:00.000Z';
const EARLIER = '2026-12-27T12:00:00.000Z';

async function community() {
  const db = await openConformanceDb(APP.tables);
  await db.run(sql`INSERT INTO profile (id, username, username_norm)
    VALUES ('alice', 'alice', 'alice'), ('bob', 'bob', 'bob'), ('zoe', 'zoe', 'zoe'), ('stranger', 'stranger', 'stranger')`);
  await db.run(sql`INSERT INTO friends_friendships (id, user_low, user_high)
    VALUES ('a', 'alice', 'bob'), ('z', 'bob', 'zoe')`);
  await db.run(sql`INSERT INTO game_lesson_completions (id, owner_id, game_id, created_at)
    VALUES ('private-lesson', 'alice', 'chess', ${EARLIER}),
      ('new', 'zoe', 'hearts', ${LAST}), ('other', 'stranger', 'pong', ${NOW})`);
  await db.run(sql`INSERT INTO game_finished_sessions
    (id, game_id, ended_at, white_id, black_id, red_id, blue_id, outcome, winners, record, space_id)
    VALUES ('secret', 'quoridor', ${NOW}, 'stranger', 'other', 'alice', 'zoe', 'draw', 'white,red', 'moves', 'private-space')`);
  return { db, [Symbol.asyncDispose]: () => db.disconnect() };
}

function openFriends(db: SqlClient, guest = false) {
  const statements: Sql<unknown>[] = [];
  const watched = withScopedRequestCache(db);
  const query = watched.query;
  watched.query = (statement) => {
    statements.push(statement);
    return query(statement);
  };
  const deps = {
    db: watched,
    registry: queryRegistry([
      friendActivity,
      recommendedFriends,
      onlineSpaceHosts,
    ]),
    runners: resultRunnerRegistry([
      friendActivityRunner,
      recommendedFriendsRunner,
      createOnlineSpaceHostsRunner({ hasAuthority: async () => false }),
    ]),
    auth: {
      actorId: 'bob',
      accountId: guest ? null : 'bob',
      deviceId: 'device',
      isAnon: guest,
      now: () => new Date(NOW),
    },
    nextCheckpoint: () => 'checkpoint',
  };
  return {
    statements,
    activity: () => runQuery(deps, { name: 'friendActivity', params: {} }),
    live: () =>
      runQuery(deps, {
        name: 'onlineSpaceHosts',
        params: { spaceIds: ['room'] },
      }),
    suggestions: () =>
      runQuery(deps, { name: 'recommendedFriends', params: { limit: 8 } }),
  };
}

const ALICE = {
  userId: 'alice',
  gameId: 'quoridor',
  kind: 'won',
  at: NOW,
  canInvite: true,
};
const ZOE = {
  userId: 'zoe',
  gameId: 'quoridor',
  kind: 'played',
  at: NOW,
  canInvite: true,
};

test('Friends shares configuration and subscription reads across suggestions and activity, with one statement each', async () => {
  await using world = await community();
  const screen = openFriends(world.db);
  const [activity, suggestions] = await Promise.all([
    screen.activity(),
    screen.suggestions(),
  ]);
  expect(suggestions).toMatchObject({ status: 'ok' });
  expect(activity).toMatchObject({
    result: { value: { items: [ALICE, ZOE] } },
  });
  expect(JSON.stringify(activity)).not.toMatch(
    /stranger|secret|private|moves|other/
  );
  expect(screen.statements).toHaveLength(4);
  for (const source of [
    'client_config',
    'billing_subscriptions',
    'game_finished_sessions',
    'mutual_counts',
  ]) {
    expect(
      screen.statements.filter((s) => s.sql.includes(source))
    ).toHaveLength(1);
  }
});

test('recent play distinguishes unscored games, individual wins and shared wins from draws', async () => {
  await using world = await community();
  for (const [outcome, winners, red, blue] of [
    ['unscored', null, 'played', 'played'],
    ['red', null, 'won', 'played'],
    ['draw', 'red,blue', 'won', 'won'],
    ['draw', 'white,black', 'played', 'played'],
    ['draw', null, 'draw', 'draw'],
  ] as const) {
    await world.db.run(sql`UPDATE game_finished_sessions
      SET outcome = ${outcome}, winners = ${winners} WHERE id = 'secret'`);
    expect(await openFriends(world.db).activity()).toMatchObject({
      result: {
        value: {
          items: [
            { ...ALICE, kind: red },
            { ...ZOE, kind: blue },
          ],
        },
      },
    });
  }
});

test('Friends with a candidate room adds only the existing live check', async () => {
  await using world = await community();
  const screen = openFriends(world.db);
  const results = await Promise.all([
    screen.activity(),
    screen.suggestions(),
    screen.live(),
  ]);
  expect(results.map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
  expect(screen.statements).toHaveLength(5);
});

test('hiding matches leaves a lesson, hiding activity removes both, invitation policy is independent', async () => {
  await using world = await community();
  await world.db.run(sql`INSERT INTO profile_privacy_settings
    (id, owner_id, account_private, activity_visibility, matches_visibility, space_invites_policy)
    VALUES ('a', 'alice', TRUE, 'friends', 'nobody', 'nobody'), ('z', 'zoe', FALSE, 'nobody', 'everyone', 'everyone')`);
  expect(await openFriends(world.db).activity()).toMatchObject({
    result: {
      value: {
        items: [
          {
            userId: 'alice',
            gameId: 'chess',
            kind: 'lesson',
            at: EARLIER,
            canInvite: false,
          },
        ],
      },
    },
  });
  await world.db.run(
    sql`UPDATE profile_privacy_settings SET profile_visibility = 'nobody'`
  );
  expect(await openFriends(world.db).activity()).toMatchObject({
    result: { value: { items: [] } },
  });
});

test('a block in either direction wins even with a surviving friendship, and guests cannot read', async () => {
  await using world = await community();
  await world.db.run(sql`INSERT INTO friends_blocks (id, blocker_id, blocked_id)
    VALUES ('one', 'alice', 'bob'), ('two', 'bob', 'zoe')`);
  expect(await openFriends(world.db).activity()).toMatchObject({
    result: { value: { items: [] } },
  });
  const guest = openFriends(world.db, true);
  expect(await guest.activity()).toMatchObject({ status: 'denied' });
  expect(
    guest.statements.some((s) => s.sql.includes('game_finished_sessions'))
  ).toBe(false);
});

test('one latest item per friend, newest first, excluding erased history, old games and former friends', async () => {
  await using world = await community();
  await world.db.run(
    sql`UPDATE game_finished_sessions SET deleted_at = ${NOW}`
  );
  await world.db.run(sql`INSERT INTO game_finished_sessions (id, game_id, ended_at, white_id, black_id, outcome)
    VALUES ('old', 'pong', '2026-11-01T00:00:00.000Z', 'zoe', 'alice', 'black'),
    ('draw', 'chess', ${LAST}, 'other', 'alice', 'draw')`);
  expect(await openFriends(world.db).activity()).toMatchObject({
    result: {
      value: {
        items: [
          { ...ALICE, kind: 'draw', gameId: 'chess', at: LAST },
          { ...ZOE, kind: 'lesson', gameId: 'hearts', at: LAST },
        ],
      },
    },
  });
  await world.db.run(
    sql`UPDATE friends_friendships SET deleted_at = ${NOW} WHERE id = 'a'`
  );
  await world.db.run(
    sql`UPDATE game_lesson_completions SET deleted_at = ${NOW}`
  );
  expect(await openFriends(world.db).activity()).toMatchObject({
    result: { value: { items: [] } },
  });
});

test('a large group still gets twelve distinct friends in one bounded history read', async () => {
  await using world = await community();
  for (let i = 0; i < 40; i++) {
    const id = `friend-${String(i).padStart(2, '0')}`;
    await world.db.run(sql`INSERT INTO profile (id) VALUES (${id})`);
    await world.db.run(sql`INSERT INTO friends_friendships (id, user_low, user_high)
      VALUES (${id}, 'bob', ${id})`);
    await world.db.run(sql`INSERT INTO game_finished_sessions (id, game_id, ended_at, white_id, black_id, outcome)
      VALUES (${id}, 'pong', ${i === 39 ? NOW : EARLIER}, ${id}, 'other', 'white')`);
  }
  const screen = openFriends(world.db);
  const result = await screen.activity();
  expect(result).toMatchObject({
    result: {
      value: {
        items: [
          ALICE,
          ...Array.from({ length: 11 }, (_, n) => ({
            userId: `friend-${String(n).padStart(2, '0')}`,
            kind: 'won',
            gameId: 'pong',
            at: EARLIER,
          })),
        ],
      },
    },
  });
  expect(screen.statements).toHaveLength(3);
  expect(
    screen.statements.filter((s) => s.sql.includes('game_finished_sessions'))
  ).toHaveLength(1);
});
