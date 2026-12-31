import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MULTIPLAYER_TOPIC_MAP } from '@product/game-matchmaking-shared/topic-map';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { encodeGenericHistoryPayload } from '@product/match-history-shared/match-history-codec';
import {
  MATCH_HISTORY_META,
  META_CODES,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';
import { friendSessionsPageSql } from '@product/match-history-shared/match-history-query-sql';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const NOW_ISO = '2026-12-30T12:00:00.000Z';

function envFor(actorId: string): MutationEnv {
  return {
    actorId,
    accountId: actorId,
    deviceId: `${actorId}-dev`,
    isAnon: false,
    now: () => new Date(NOW_ISO),
    serverNow: () => new Date(NOW_ISO),
    createId: () => 'id-1',
  };
}

test('multiplayer topic map keeps legacy deleted prefix detection', () => {
  expect(
    MULTIPLAYER_TOPIC_MAP.chess_multiplayer_games.reachesBehindBookmarks?.({
      white_id: 'deleted:m1:white',
    })
  ).toBe(true);
});

test('dual-read session query returns legacy and compact rows only', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
  ]);
  try {
    const onlineMeta = MATCH_HISTORY_META.pack({
      codecVersion: 1,
      gameKind: 'custom',
      timeControlId: META_CODES.timeControl('5+0'),
      outcome: 'white',
      reasonCode: META_CODES.reason('completed'),
      flags: META_FLAG.rated,
    });
    const friendMeta = MATCH_HISTORY_META.pack({
      codecVersion: 1,
      gameKind: 'custom',
      timeControlId: 0,
      outcome: 'black',
      reasonCode: META_CODES.reason('completed'),
      flags: META_FLAG.friendSpace,
    });
    const payload = encodeGenericHistoryPayload({
      v: 1,
      g: 'custom',
      m: ['e2e3'],
    });
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, updated_at, white_id, black_id, fen, pgn, outcome)
      VALUES ('legacy-1', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', 'f', '', 'white')`);
    await db.run(sql`INSERT INTO match_history
      (id, created_at, updated_at, white_id, black_id, meta, ratings, payload)
      VALUES ('mh-online', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', ${onlineMeta}, NULL, ${payload}),
             ('mh-friend', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', ${friendMeta}, NULL, ${payload})`);
    const answer = await runQuery(
      {
        db,
        registry: queryRegistry([multiplayerSessionQuery]),
        auth: envFor('alice'),
        nextCheckpoint: () => 'cp',
      },
      { name: multiplayerSessionQuery.name, params: {} }
    );
    if (!('tables' in answer)) throw new Error(answer.status);
    const ids = (answer.tables['chess_multiplayer_games'] ?? []).map((row) =>
      String(row['id'])
    );
    expect(ids.sort()).toEqual(['legacy-1', 'mh-online']);
  } finally {
    await db.disconnect();
  }
});

test('friend history never assigns an unknown game or an unreadable future format to another game', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  try {
    for (const [id, gameKind, codecVersion] of [
      ['kept', 'custom', 1],
      ['unknown', 'unknown', 1],
      ['future', 'custom', 2],
    ] as const) {
      const meta = MATCH_HISTORY_META.pack({
        codecVersion,
        gameKind,
        timeControlId: 0,
        outcome: 'black',
        reasonCode: 0,
        flags: META_FLAG.friendSpace,
      });
      await db.run(sql`INSERT INTO match_history
        (id,created_at,updated_at,white_id,black_id,meta,payload)
        VALUES (${id},${NOW_ISO},${NOW_ISO},'alice','bob',${meta},'record')`);
      await db.run(sql`INSERT INTO match_history_spaces
        (id,match_id,space_id,ended_at) VALUES (${id},${id},'space',${NOW_ISO})`);
    }
    const page = async (game: string) => {
      const query = friendSessionsPageSql('alice', game, {
        beforeAt: NOW_ISO,
        beforeId: 'zzz',
      });
      const rows = await db.query(query);
      return rows.map((row) => row['id']);
    };
    expect(await page('new-game')).toEqual([]);
    expect(await page('custom')).toEqual(['kept']);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM match_history`)
    ).toHaveLength(3);
  } finally {
    await db.disconnect();
  }
});
