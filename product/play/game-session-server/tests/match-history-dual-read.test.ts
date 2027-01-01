import { expect, test } from 'bun:test';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql, { Sql } from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MULTIPLAYER_TOPIC_MAP } from '@product/game-matchmaking-shared/topic-map';
import {
  keepFinishedSessions,
  keptSessionOf,
} from '@product/game-session-app-module-shared/finished-sessions';
import {
  FINISHED_SESSIONS_START,
  finishedSessionsQuery,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { encodeGenericHistoryPayload } from '@product/match-history-shared/match-history-codec';
import {
  DELETED_ACCOUNT_LABEL,
  MATCH_HISTORY_META,
  META_CODES,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';
import {
  eraseMatchHistory,
  exportMatchHistoryRecord,
  friendSessionsPageSql,
} from '@product/match-history-shared/match-history-query-sql';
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

const customRules: GameRules = {
  id: 'custom',
  recognizes: (fen) => fen.startsWith('custom:'),
  initial: () => 'custom:0',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => false,
  moves: () => [],
};

const CUSTOM_GAME: RegisteredGame = {
  rules: customRules,
  capabilities: {
    matchmaking: {
      namespace: 'custom/',
      clockChoices: true,
      notice: {
        side: (side) => side,
        ending: () => undefined,
        timeoutDraw: () => 'flag',
      },
    },
    history: { record: () => '' },
  },
};

const CUSTOM_RULES = createTurnGames([CUSTOM_GAME]);

function makeCustomSession() {
  const base = newGameSession({
    id: 'q-1',
    creator: 'alice',
    position: 'custom:4',
  });
  return {
    ...base,
    white: { kind: 'person' as const, person: 'alice' },
    black: { kind: 'person' as const, person: 'bob' },
    status: 'completed' as const,
    startedAt: Date.parse(NOW_ISO) - 30_000,
    endedAt: Date.parse(NOW_ISO),
    moves: [{ uci: 'e2e3', san: 'e3' }],
    outcome: 'white wins',
  };
}

async function readCustomFriendRows(
  db: Awaited<ReturnType<typeof openConformanceDb>>,
  actorId: string
) {
  const answer = await runQuery(
    {
      db,
      registry: queryRegistry([finishedSessionsQuery]),
      auth: envFor(actorId),
      nextCheckpoint: () => 'cp',
    },
    {
      name: finishedSessionsQuery.name,
      params: { gameId: 'custom', ...FINISHED_SESSIONS_START },
    }
  );
  if (!('tables' in answer)) throw new Error(answer.status);
  return answer.tables['game_finished_sessions'] ?? [];
}

test('friend-space known game writes compact match_history row with zero game_finished_sessions rows', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  try {
    const session = makeCustomSession();
    const aliceEnv = envFor('alice');
    await keepFinishedSessions(
      {
        tx: wrapMutationDb(db, aliceEnv).tx,
        env: { ...aliceEnv, turnGames: CUSTOM_RULES },
      },
      'space-q',
      { current: session, history: [] }
    );
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM game_finished_sessions`)
    ).toEqual([]);
    const mh = await db.query(sql<Record<string, unknown>>`
      SELECT id, white_id, black_id, payload, meta FROM match_history`);
    expect(mh).toHaveLength(1);
    expect(String(mh[0]?.['payload'])).not.toContain('alice');
    expect(String(mh[0]?.['payload'])).not.toContain('bob');
    await expect(
      keepFinishedSessions(
        {
          tx: wrapMutationDb(db, aliceEnv).tx,
          env: { ...aliceEnv, turnGames: CUSTOM_RULES },
        },
        'space-q',
        {
          current: { ...session, moves: [{ uci: 'd2d3', san: 'd3' }] },
          history: [],
        }
      )
    ).rejects.toThrow('Conflicting');
    const bobRows = await readCustomFriendRows(db, 'bob');
    expect(bobRows.map(keptSessionOf)).toMatchObject([
      {
        id: 'q-1',
        fen: 'custom:4',
        moves: [{ uci: 'e2e3', san: 'e3' }],
        outcome: 'white wins',
      },
    ]);
    await eraseMatchHistory({
      tx: wrapMutationDb(db, aliceEnv).tx,
      env: aliceEnv,
    });
    const bobRow = (await readCustomFriendRows(db, 'bob'))[0];
    expect(bobRow?.['white_id']).toBe('deleted:space-q:q-1:white');
    expect(keptSessionOf(bobRow ?? {})).toMatchObject({
      white: { kind: 'person', person: 'deleted' },
      black: { kind: 'person', person: 'bob' },
    });
  } finally {
    await db.disconnect();
  }
});

async function seedAndArchiveOnlineCustom(
  db: Awaited<ReturnType<typeof openConformanceDb>>
) {
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, match_id, created_at, updated_at, white_id, black_id, fen, pgn, turn_times, revision, turn, outcome, time_control, stakes, white_rating, black_rating)
    VALUES ('mp-q1', 'mp-q1', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', 'custom:0', 'e2e3 e8e7', '1,white,1000,299000;2,black,1200,298800;', 2, 'alice', 'ongoing', 'custom/5+0', 'rated', '1500?', '1500?')`);
  const repo = new MultiplayerGameRepository(db);
  const before = await repo.byId('mp-q1');
  if (before === null) throw new Error('missing seeded game');
  const after: MultiplayerGame = {
    ...before,
    fen: 'custom:2',
    outcome: 'white',
    reason: 'resign',
    turn: '',
  };
  await repo.save(before, after, Date.parse(NOW_ISO) + 30_000, {
    server: true,
  });
  return repo;
}

async function verifyCustomRecordAndErase(
  db: Awaited<ReturnType<typeof openConformanceDb>>
) {
  const [recordRunner, activityRunner, leaderboard] =
    profileMatchRunners(CUSTOM_RULES);
  const ctx = {
    db: {
      query: (q: Sql<unknown>) =>
        db.query(Sql.retype<Record<string, unknown>>(q)),
    },
    env: envFor('alice'),
  };
  const player = { userId: 'alice' };
  expect(await recordRunner.run(ctx, player)).toEqual({
    finished: 1,
    won: 1,
    drawn: 0,
  });
  expect(await activityRunner.run(ctx, player)).toMatchObject({
    recent: [
      { id: 'mp-q1', gameId: 'custom', result: 'won', startedAt: NOW_ISO },
    ],
  });
  const filter = { gameId: 'custom', speed: 'blitz' } as const;
  expect(await leaderboard.run(ctx, { ...player, filter })).toMatchObject({
    overall: {
      entries: [
        { person: 'alice', games: 1, wins: 1 },
        { person: 'bob', games: 1, wins: 0 },
      ],
    },
  });
  const aliceEnv = envFor('alice');
  await eraseMatchHistory({
    tx: wrapMutationDb(db, aliceEnv).tx,
    env: aliceEnv,
  });
  const [afterErase] = await db.query(sql<Record<string, unknown>>`
    SELECT * FROM match_history WHERE id = 'mp-q1'`);
  expect(exportMatchHistoryRecord(afterErase ?? {})).toMatchObject({
    white: DELETED_ACCOUNT_LABEL,
    black: 'bob',
  });
}

test('completed online match archives to match_history, clears legacy pgn/turn_times, and never double-counts', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    ...FRIENDS_TABLES,
    ...OUTBOX_TABLES,
    matchmakingOwners,
    finishedSessions,
  ]);
  try {
    const repo = await seedAndArchiveOnlineCustom(db);
    const stub = await db.query(sql<{ pgn: string; turn_times: string | null }>`
      SELECT pgn, turn_times FROM chess_multiplayer_games WHERE id = 'mp-q1'`);
    expect(stub).toEqual([{ pgn: '', turn_times: null }]);
    const archived = await db.query(sql<Record<string, unknown>>`
      SELECT * FROM match_history WHERE id = 'mp-q1'`);
    expect(archived).toHaveLength(1);
    expect(await repo.byId('mp-q1')).toMatchObject({ pgn: 'e2e3 e8e7' });
    const session = await runQuery(
      {
        db,
        registry: queryRegistry([multiplayerSessionQuery]),
        auth: envFor('alice'),
        nextCheckpoint: () => 'cp',
      },
      { name: multiplayerSessionQuery.name, params: {} }
    );
    if (!('tables' in session)) throw new Error(session.status);
    const games = session.tables['chess_multiplayer_games'] ?? [];
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      id: 'mp-q1',
      match_id: 'mp-q1',
      pgn: 'e2e3 e8e7',
      fen: 'custom:2',
      outcome: 'white',
    });
    await verifyCustomRecordAndErase(db);
  } finally {
    await db.disconnect();
  }
});
