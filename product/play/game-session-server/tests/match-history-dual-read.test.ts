import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MULTIPLAYER_TOPIC_MAP } from '@product/game-matchmaking-shared/topic-map';
import { encodeGenericHistoryPayload } from '@product/match-history-shared/match-history-codec';
import {
  MATCH_HISTORY_META,
  META_CODES,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';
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
      gameKind: 'quoridor',
      timeControlId: META_CODES.timeControl('5+0'),
      outcome: 'white',
      reasonCode: META_CODES.reason('completed'),
      flags: META_FLAG.rated,
    });
    const friendMeta = MATCH_HISTORY_META.pack({
      codecVersion: 1,
      gameKind: 'quoridor',
      timeControlId: 0,
      outcome: 'black',
      reasonCode: META_CODES.reason('completed'),
      flags: META_FLAG.friendSpace,
    });
    const payload = encodeGenericHistoryPayload({
      v: 1,
      g: 'quoridor',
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
