import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { withScopedRequestCache } from '@platform/sql-client-shared/statement-cache';
import sql, { bulk } from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  MULTIPLAYER_SESSION_GAMES_LIMIT,
  multiplayerSessionQuery,
} from '@product/match-projection-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  PROFILE_KEPT_QUERIES,
  withKeptActivity,
  withKeptRecord,
} from '@product/game-matchmaking-shared/profile-kept-games';
import {
  type MatchActivityEntry,
  type MatchRecordCounts,
  matchActivity,
  matchRecord,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

async function openPlayedGames() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...FRIENDS_TABLES,
    ...BILLING_TABLES,
    finishedSessions,
  ]);
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, white_id, black_id, outcome)
    VALUES
    ('matched win', '2026-10-21', 'fen', 'me', 'b', 'white'),
    ('matched loss', '2026-10-23', 'fen', 'b', 'me', 'white')`);
  return { db, [Symbol.asyncDispose]: () => db.disconnect() };
}

function playInSpace(db: SqlClient) {
  return db.run(sql`INSERT INTO game_finished_sessions
    (id, space_id, game_id, started_at, white_id, black_id, red_id, outcome, winners, deleted_at)
    VALUES
    ('den:won', 'den', 'race', '2026-10-30', 'me', 'b', NULL, 'white', NULL, NULL),
    ('den:drawn', 'den', 'duel', '2026-10-22', 'b', 'me', NULL, 'draw', NULL, NULL),
    ('den:shared', 'den', 'race', '2026-10-20', 'a', 'b', 'me', 'draw', 'white,red', NULL),
    ('den:lost', 'den', 'race', '2026-10-19', 'me', 'b', NULL, 'black', NULL, NULL),
    ('den:unscored', 'den', 'race', '2026-10-31', 'me', 'b', NULL, 'unscored', NULL, NULL),
    ('den:watched', 'den', 'race', '2026-10-31', 'a', 'b', NULL, 'white', NULL, NULL),
    ('den:removed', 'den', 'race', '2026-10-31', 'me', 'b', NULL, 'white', NULL, '2026-11-01')`);
}

async function profileOfMe(db: SqlClient, viewer: string) {
  const deps = {
    db: withScopedRequestCache(db),
    registry: queryRegistry([
      multiplayerSessionQuery,
      ...PROFILE_MATCH_QUERIES,
      ...PROFILE_KEPT_QUERIES,
    ]),
    runners: resultRunnerRegistry(profileMatchRunners(createTurnGames([]))),
    auth: {
      actorId: viewer,
      deviceId: 'device',
      accountId: viewer,
      isAnon: false,
      now: () => new Date(0),
    },
    nextCheckpoint: () => 'checkpoint',
  };
  const ask = (name: string, params: Record<string, unknown>) =>
    runQuery(deps, { name, params });
  const [record, activity, leaderboard, session] = await Promise.all([
    ask('matchRecord', { userId: 'me' }),
    ask('matchActivity', { userId: 'me' }),
    ask('matchLeaderboard', { userId: 'me' }),
    ask('chessMultiplayerSession', {}),
  ]);
  const [keptRecord, keptActivity] = await Promise.all([
    ask('matchKeptRecord', { userId: 'me' }),
    ask('matchKeptActivity', { userId: 'me' }),
  ]);
  return [
    shown(record, keptRecord, (played, kept) =>
      withKeptRecord(recordOf(played), recordOf(kept))
    ),
    shown(activity, keptActivity, (played, kept) => ({
      recent: withKeptActivity(recentOf(played), recentOf(kept)),
    })),
    leaderboard,
    session,
  ] as const;
}

type Answer = Awaited<ReturnType<typeof runQuery>>;

function validated<T>(
  schema: {
    readonly '~standard': {
      readonly validate: (
        value: unknown
      ) =>
        | { readonly value: T; readonly issues?: undefined }
        | { readonly issues: readonly unknown[] }
        | Promise<unknown>;
    };
  },
  value: unknown
): T {
  const checked = schema['~standard'].validate(value);
  if (checked instanceof Promise || checked.issues !== undefined)
    throw new Error('the answer does not match its query result');
  return checked.value;
}

function recordOf(value: unknown): MatchRecordCounts {
  return validated(matchRecord.result, value);
}

function recentOf(value: unknown): readonly MatchActivityEntry[] {
  return validated(matchActivity.result, value).recent;
}

function valueOf(answer: Answer): unknown {
  expect(answer).toMatchObject({ status: 'ok' });
  return 'result' in answer ? answer.result.value : undefined;
}

function shown(
  played: Answer,
  kept: Answer,
  merge: (played: unknown, kept: unknown) => unknown
) {
  return {
    status: 'ok',
    result: { value: merge(valueOf(played), valueOf(kept)) },
  };
}

test.each(['me', 'a stranger'])(
  'to %s, a friend game counts in the record and among the latest games, without naming its space, and ranks nobody',
  async (viewer) => {
    await using played = await openPlayedGames();
    const [, , ranked] = await profileOfMe(played.db, viewer);
    await playInSpace(played.db);
    const [record, activity, leaderboard] = await profileOfMe(
      played.db,
      viewer
    );
    expect(record).toMatchObject({
      result: { value: { finished: 6, won: 3, drawn: 1 } },
    });
    expect(activity).toMatchObject({
      result: {
        value: {
          recent: [
            {
              id: 'won',
              gameId: 'race',
              result: 'won',
              startedAt: '2026-10-30T00:00:00.000Z',
            },
            { id: 'matched loss', gameId: null, result: 'lost' },
            { id: 'drawn', gameId: 'duel', result: 'draw' },
            { id: 'matched win', gameId: null, result: 'won' },
            { id: 'shared', gameId: 'race', result: 'won' },
          ],
        },
      },
    });
    expect(leaderboard).toEqual(ranked);
  }
);

test('a person with more matched games than a batch may share still gets every game counted', async () => {
  await using played = await openPlayedGames();
  await playInSpace(played.db);
  const more = Array.from(
    { length: MULTIPLAYER_SESSION_GAMES_LIMIT },
    (_, index) => `more ${String(index)}`
  );
  await played.db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, white_id, black_id, outcome)
    VALUES ${bulk(more.map((id) => [id, '2026-11-01', 'me', 'b', 'white']))}`);
  const [record, activity] = await profileOfMe(played.db, 'me');
  expect(record).toMatchObject({
    result: { value: { finished: more.length + 6, won: more.length + 3 } },
  });
  expect(activity).toMatchObject({ status: 'ok' });
});
