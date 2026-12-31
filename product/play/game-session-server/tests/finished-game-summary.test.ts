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
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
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

async function seedDirectGames(
  db: Awaited<ReturnType<typeof openConformanceDb>>
) {
  await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, fen, time_control, white_id, black_id, outcome, deleted_at)
      VALUES
      ('m1', '2026-10-21', 'game-a/start', 'game-a/5+0', 'me', 'bob', 'white', NULL),
      ('m2', '2026-10-22', 'game-b/start', 'game-b/10+5', 'me', 'cat', 'white', NULL)`);
}

function makeProfileDeps(client: ReturnType<typeof withScopedRequestCache>) {
  return {
    db: client,
    registry: queryRegistry([
      multiplayerSessionQuery,
      ...PROFILE_MATCH_QUERIES,
      ...PROFILE_KEPT_QUERIES,
    ]),
    runners: resultRunnerRegistry(profileMatchRunners(twoGames)),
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
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    finishedSessions,
  ]);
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
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    finishedSessions,
  ]);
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
    const db = await openConformanceDb([
      ...MULTIPLAYER_TABLES,
      ...FRIENDS_TABLES,
      ...PROFILE_TABLES,
      ...BILLING_TABLES,
      finishedSessions,
    ]);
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
