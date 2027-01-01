import { expect, test } from 'bun:test';
import {
  propagateRequestMeta,
  requestReadSharing,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql, { Sql } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { PROFILE_KEPT_QUERIES } from '@product/game-matchmaking-shared/profile-kept-games';
import { PROFILE_MATCH_QUERIES } from '@product/game-matchmaking-shared/profile-match-queries';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import {
  compareRecentItems,
  finishedGamesFromSession,
  gameBoardsFromSql,
  parseFinishedSummary,
  parseKeptSummary,
  recentFromRaw,
} from '@product/game-session-server/finished-game-summary';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { encodeGenericHistoryPayload } from '@product/match-history-shared/match-history-codec';
import {
  MATCH_HISTORY_META,
  META_CODES,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const notice = {
  side: () => '',
  ending: () => undefined,
  timeoutDraw: () => '',
};

function makeGame(id: string, prefix: string): RegisteredGame {
  const rules: GameRules = {
    id,
    recognizes: (fen) => fen.startsWith(prefix),
    initial: () => `${prefix}start`,
    play: () => null,
    replay: () => '',
    legal: () => [],
    canWin: () => false,
    moves: () => [],
  };
  return {
    rules,
    capabilities: {
      matchmaking: { namespace: prefix, clockChoices: true, notice },
      history: { record: () => '' },
    },
  };
}

const twoGames = createTurnGames([
  makeGame('game-a', 'game-a/'),
  makeGame('game-b', 'game-b/'),
]);

test('parseFinishedSummary ignores invalid rows', () => {
  const finished = parseFinishedSummary(
    [
      {
        k: 'r',
        id: 'bad',
        res: 'bogus',
        ts: '2026-10-20T00:00:00.000Z',
        tc: '5+0',
        f: '',
      },
      {
        k: 'r',
        id: 'ok',
        res: 'won',
        ts: '2026-10-21T00:00:00.000Z',
        tc: '',
        f: '',
      },
      { k: 's', n: 1, w: 1, d: 0 },
    ],
    'me'
  );
  expect(finished.kind).toBe('sql');
  if (finished.kind === 'sql') {
    expect(finished.recent.map((item) => item.id)).toEqual(['ok']);
    expect(finished.counts).toEqual({ finished: 1, won: 1, drawn: 0 });
  }
});

test('parseKeptSummary detects raw rows and skips invalid entries while Date timestamps sort cleanly', () => {
  expect(parseKeptSummary([{ id: 'raw-1' }])).toEqual({
    kind: 'raw',
    rows: [{ id: 'raw-1' }],
  });
  expect(
    parseKeptSummary([
      { k: 'x' },
      {
        k: 'r',
        id: 'sp:bad',
        sp: 'sp',
        g: 'game-a',
        res: 'bogus',
        ts: '2026-10-20T00:00:00.000Z',
      },
      {
        k: 'r',
        id: 'sp:ok',
        sp: 'sp',
        g: 'game-a',
        res: 'draw',
        ts: '2026-10-21T00:00:00.000Z',
      },
      { k: 's', n: 2, w: 0, d: 1 },
    ])
  ).toMatchObject({
    kind: 'sql',
    counts: { finished: 2, won: 0, drawn: 1 },
    recent: [{ id: 'ok', gameId: 'game-a', result: 'draw' }],
  });

  const sorted = finishedGamesFromSession([
    {
      id: 'b',
      outcome: 'white',
      created_at: new Date('2026-10-21T00:00:00.000Z'),
    },
    {
      id: 'a',
      outcome: 'white',
      created_at: new Date('2026-10-21T00:00:00.000Z'),
    },
    {
      id: 'c',
      outcome: 'black',
      created_at: new Date('2026-10-22T00:00:00.000Z'),
    },
  ]);
  expect(sorted.map((row) => row['id'])).toEqual(['c', 'a', 'b']);
});

test('gameBoardsFromSql handles direct multi-game boards, empty game keys, and single-speed games', () => {
  const summary = parseFinishedSummary(
    [
      { k: 's', n: 3, w: 2, d: 0 },
      { k: 'p', g: 'game-b', f: '', sp: 'blitz' },
      { k: 'p', g: 'game-a', f: '', sp: 'blitz' },
      { k: 'p', g: 'game-a', f: '', sp: 'rapid' },
      { k: 'g', g: '', f: '', p: 'ghost', w: 1, n: 1, d: 1, t: 1 },
      { k: 'g', g: 'game-a', f: '', p: 'me', w: 2, n: 2, d: 1, t: 2 },
      { k: 'g', g: 'game-a', f: '', p: 'bob', w: 0, n: 2, d: 2, t: 2 },
      { k: 'g', g: 'game-b', f: '', p: 'me', w: 1, n: 1, d: 1, t: 1 },
    ],
    'me'
  );
  expect(summary.kind).toBe('sql');
  if (summary.kind === 'sql') {
    expect(gameBoardsFromSql(summary, () => null, 'me')).toEqual([
      {
        id: 'game-a',
        entries: [
          { person: 'me', wins: 2, games: 2, rank: 1 },
          { person: 'bob', wins: 0, games: 2, rank: 2 },
        ],
        total: 2,
        speeds: ['blitz', 'rapid'],
      },
      {
        id: 'game-b',
        entries: [{ person: 'me', wins: 1, games: 1, rank: 1 }],
        total: 1,
      },
    ]);
  }

  const single = parseFinishedSummary(
    [
      { k: 's', n: 1, w: 1, d: 0 },
      { k: 'p', g: 'game-a', f: '', sp: 'blitz' },
    ],
    'me'
  );
  if (single.kind === 'sql') {
    expect(gameBoardsFromSql(single, () => null, 'me')).toEqual([]);
  }
});

const profileTables = [
  ...MULTIPLAYER_TABLES,
  ...FRIENDS_TABLES,
  ...PROFILE_TABLES,
  ...BILLING_TABLES,
  finishedSessions,
];

async function seedDirectGames(
  db: Awaited<ReturnType<typeof openConformanceDb>>
) {
  await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, fen, time_control, white_id, black_id, outcome, deleted_at, stakes)
      VALUES
      ('m1', '2026-10-21', 'game-a/start', 'game-a/5+0', 'me', 'bob', 'white', NULL,'rated'),
      ('m2', '2026-10-22', 'game-b/start', 'game-b/10+5', 'me', 'cat', 'white', NULL,'rated')`);
}

function makeProfileDeps(
  client: ReturnType<typeof withScopedRequestCache>,
  games = twoGames
) {
  return {
    db: client,
    registry: queryRegistry([
      multiplayerSessionQuery,
      ...PROFILE_MATCH_QUERIES,
      ...PROFILE_KEPT_QUERIES,
    ]),
    runners: resultRunnerRegistry(profileMatchRunners(games)),
    auth: {
      actorId: 'me',
      deviceId: 'device',
      accountId: 'me',
      isAnon: false,
      now: () => new Date(0),
    },
    nextCheckpoint: () => 'cp-1',
  };
}

test('profile runners cover direct boards, raw kept cache reuse, and unmatched filters', async () => {
  const db = await openConformanceDb(profileTables);
  try {
    await seedDirectGames(db);
    const cachedDb = withScopedRequestCache(db);
    await requestReadSharing.shareRows(
      cachedDb,
      'game_finished_sessions',
      'game_finished_sessions:me',
      async () => [
        {
          id: 'sp:f1',
          space_id: 'sp',
          game_id: 'game-a',
          created_at: '2026-10-23',
          white_id: 'me',
          black_id: 'dan',
          outcome: 'white',
        },
      ]
    );
    const deps = makeProfileDeps(cachedDb);
    const [recordRes, keptRes, boardRes, emptyFilterRes] = await Promise.all([
      runQuery(deps, { name: 'matchRecord', params: { userId: 'me' } }),
      runQuery(deps, { name: 'matchKeptRecord', params: { userId: 'me' } }),
      runQuery(deps, { name: 'matchLeaderboard', params: { userId: 'me' } }),
      runQuery(deps, {
        name: 'matchLeaderboard',
        params: {
          userId: 'me',
          filter: { gameId: 'unknown', speed: 'blitz' },
        },
      }),
    ]);
    expect(recordRes).toMatchObject({
      status: 'ok',
      result: { value: { finished: 2, won: 2, drawn: 0 } },
    });
    expect(keptRes).toMatchObject({
      status: 'ok',
      result: { value: { finished: 1, won: 1, drawn: 0 } },
    });
    expect(boardRes).toMatchObject({
      status: 'ok',
      result: { value: { games: [{ id: 'game-a' }, { id: 'game-b' }] } },
    });
    expect(emptyFilterRes).toMatchObject({
      status: 'ok',
      result: { value: { overall: { entries: [], total: 0 }, games: [] } },
    });
  } finally {
    await db.disconnect();
  }
});

test('filtered matchLeaderboard reuses shared chessMultiplayerSession games', async () => {
  const db = await openConformanceDb(profileTables);
  try {
    await seedDirectGames(db);
    const sharedDeps = makeProfileDeps(withScopedRequestCache(db));
    const [, filteredShared] = await Promise.all([
      runQuery(sharedDeps, { name: 'chessMultiplayerSession', params: {} }),
      runQuery(sharedDeps, {
        name: 'matchLeaderboard',
        params: {
          userId: 'me',
          filter: { gameId: 'game-a', speed: 'blitz' },
        },
      }),
    ]);
    expect(filteredShared).toMatchObject({
      status: 'ok',
      result: {
        value: {
          filter: { gameId: 'game-a', speed: 'blitz' },
          overall: { total: 2 },
        },
      },
    });
  } finally {
    await db.disconnect();
  }
});

test.each(['board first', 'session first', 'session authorized but waiting'])(
  'a filtered board hides blocked players alongside a session (%s)',
  async (order) => {
    const db = await openConformanceDb(profileTables);
    try {
      await seedDirectGames(db);
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('block','bob','me')`
      );
      const deps = makeProfileDeps(withScopedRequestCache(db));
      const session = () =>
        runQuery(deps, { name: 'chessMultiplayerSession', params: {} });
      const board = () =>
        runQuery(deps, {
          name: 'matchLeaderboard',
          params: {
            userId: 'me',
            filter: { gameId: 'game-a', speed: 'blitz' },
          },
        });
      const read = async () => {
        if (order === 'session authorized but waiting') {
          await multiplayerSessionQuery.authorize?.(
            {
              db: propagateRequestMeta(deps.db, {
                query: (statement: Sql<unknown>) =>
                  deps.db.query(Sql.retype<Record<string, unknown>>(statement)),
              }),
              env: deps.auth,
            },
            {}
          );
          return board();
        }
        const first = order === 'board first';
        const results = await Promise.all(
          first ? [board(), session()] : [session(), board()]
        );
        return results[first ? 0 : 1];
      };
      expect(await read()).toMatchObject({
        status: 'ok',
        result: {
          value: { overall: { entries: [{ person: 'me' }], total: 1 } },
        },
      });
    } finally {
      await db.disconnect();
    }
  }
);

// regression: same-day-matches-listed-out-of-order
test('recent matches keep their order when one list comes from SQL text and the other from raw rows', () => {
  const kept = parseKeptSummary([
    {
      k: 'r',
      id: 'space:evening',
      sp: 'space',
      g: 'game-a',
      res: 'won',
      ts: '2026-10-20 18:00:00+00',
    },
    {
      k: 'r',
      id: 'space:at-nine',
      sp: 'space',
      g: 'game-a',
      res: 'won',
      ts: '2026-10-20 09:00:00+00',
    },
  ]);
  if (kept.kind !== 'sql') throw new Error('expected the summary from SQL');
  const matched = recentFromRaw(
    [
      {
        id: 'matched-at-nine',
        created_at: '2026-10-20T09:00:00.000Z',
        outcome: 'draw',
        white_id: 'me',
        black_id: 'you',
        fen: '',
        time_control: null,
      },
    ],
    'me'
  );
  expect(
    [...matched, ...kept.recent].sort(compareRecentItems).map(({ id }) => id)
  ).toEqual(['evening', 'at-nine', 'matched-at-nine']);
});

test('only rated games affect the overall, game and speed leaderboards, including when the session is already loaded', async () => {
  const db = await openConformanceDb(profileTables);
  try {
    await seedDirectGames(db);
    const boards = async (shared: boolean) => {
      const deps = makeProfileDeps(withScopedRequestCache(db));
      if (shared)
        await runQuery(deps, { name: 'chessMultiplayerSession', params: {} });
      const userId = 'me';
      const filter = { gameId: 'game-a', speed: 'blitz' };
      return Promise.all([
        runQuery(deps, { name: 'matchLeaderboard', params: { userId } }),
        runQuery(deps, {
          name: 'matchLeaderboard',
          params: { userId, filter },
        }),
      ]);
    };
    const before = await boards(false);
    for (const board of before) expect(board).toMatchObject({ status: 'ok' });
    const otherStakes = ['casual', null, 'RATED', 'casual'];
    for (const [index, stakes] of otherStakes.entries()) {
      await db.run(sql`INSERT INTO chess_multiplayer_games (id, created_at, fen, time_control, white_id, black_id, outcome, stakes)
        VALUES (${'other-' + index},'2026-10-28','game-a/start',${index === 3 ? 'game-a/15+10' : 'game-a/5+0'},'me','new','white',${stakes})`);
    }
    expect(await boards(false)).toEqual(before);
    expect(await boards(true)).toEqual(before);
    const deps = makeProfileDeps(withScopedRequestCache(db));
    expect(
      await runQuery(deps, { name: 'matchRecord', params: { userId: 'me' } })
    ).toMatchObject({ result: { value: { finished: 6, won: 6 } } });
  } finally {
    await db.disconnect();
  }
});

async function seedMixedHistory(
  db: Awaited<ReturnType<typeof openConformanceDb>>,
  userId: string
) {
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, time_control, white_id, black_id, outcome, stakes)
    VALUES ('old-rated', '2026-10-21', 'game-a-fen', '5+0', ${userId}, 'bob', 'white', 'rated'),
           ('old-unset', '2026-10-22', 'game-a-fen', '5+0', ${userId}, 'eve', 'white', NULL)`);
  const payload = encodeGenericHistoryPayload({ v: 1, g: 'custom', m: [] });
  for (const [opponent, flags, codecVersion] of [
    ['ann', META_FLAG.rated, 1],
    ['blocked', META_FLAG.rated, 1],
    ['cat', 0, 1],
    ['dan', META_FLAG.rated, 2],
  ] as const) {
    const meta = MATCH_HISTORY_META.pack({
      codecVersion,
      gameKind: 'custom',
      timeControlId: META_CODES.timeControl('5+0'),
      outcome: 'white',
      reasonCode: META_CODES.reason('completed'),
      flags,
    });
    await db.run(sql`INSERT INTO match_history
      (id, created_at, updated_at, white_id, black_id, meta, ratings, payload)
      VALUES (${opponent}, '2026-10-23', '2026-10-23', ${userId}, ${opponent}, ${meta}, NULL, ${payload})`);
  }
}

test('only rated results rank visible players across both history formats', async () => {
  const db = await openConformanceDb(profileTables);
  const userId = 'me';
  const games = createTurnGames([
    { ...makeGame('game-a', ''), unprefixedNamespace: true },
  ]);
  try {
    await seedMixedHistory(db, userId);
    await db.run(
      sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('block','blocked',${userId})`
    );
    for (const shared of [false, true]) {
      const deps = makeProfileDeps(withScopedRequestCache(db), games);
      if (shared)
        await runQuery(deps, { name: 'chessMultiplayerSession', params: {} });
      expect(
        await runQuery(deps, { name: 'matchRecord', params: { userId } })
      ).toMatchObject({ result: { value: { finished: 6, won: 6 } } });
      for (const filter of [undefined, { gameId: 'game-a', speed: 'blitz' }]) {
        const board = await runQuery(deps, {
          name: 'matchLeaderboard',
          params: { userId, filter },
        });
        expect(board).toMatchObject({
          result: {
            value: {
              overall: {
                total: 3,
                entries: [
                  { person: userId, games: 3, wins: 3 },
                  { person: 'ann' },
                  { person: 'bob' },
                ],
              },
            },
          },
        });
      }
    }
  } finally {
    await db.disconnect();
  }
});
