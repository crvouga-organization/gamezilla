import { expect, test } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import {
  type MatchSpeedFilter,
  matchLeaderboard,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { profileMatchRunners } from '@libs/game-session-server-ts/profile-match-runners';
import { PLAYABLE_GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

const games = createTurnGames(
  PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
);
const [, , runner] = profileMatchRunners(games);
const hillBlitz = { gameId: 'quoridor-hill', speed: 'blitz' } as const;

function ranking(db: SqlClient, actorId: string, filter?: MatchSpeedFilter) {
  return runQuery(
    {
      db,
      registry: queryRegistry([matchLeaderboard]),
      runners: { matchLeaderboard: runner },
      auth: {
        actorId,
        deviceId: 'device',
        accountId: actorId,
        isAnon: false,
        now: () => new Date(0),
      },
      nextCheckpoint: () => 'leaderboard',
    },
    { name: 'matchLeaderboard', params: { userId: 'me', filter } }
  );
}

async function seed(db: SqlClient) {
  const hill = games.forControl('quoridor-hill/3+2').initial();
  const duel = games.forControl('quoridor/3+2').initial();
  const chess = games.forControl('3+2').initial();
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, time_control, white_id, black_id, red_id, blue_id, outcome, deleted_at)
    VALUES
    ('north', '2026-10-21', ${hill}, 'quoridor-hill/3+2', 'a', 'b', 'me', 'c', 'red', NULL),
    ('east', '2026-10-22', ${hill}, 'quoridor-hill/5+0', 'a', 'b', 'c', 'me', 'white', NULL),
    ('tie', '2026-10-23', ${hill}, 'quoridor-hill/5+3', 'me', 'b', 'deleted:gone', 'c', 'draw', NULL),
    ('daily', '2026-10-24', ${hill}, 'quoridor-hill/1d', 'a', 'b', 'c', 'me', 'blue', NULL),
    ('duel', '2026-10-25', ${duel}, 'quoridor/3+2', 'd', 'me', NULL, NULL, 'black', NULL),
    ('chess', '2026-10-26', ${chess}, '3+2', 'e', 'me', NULL, NULL, 'white', NULL),
    ('legacy', '2026-10-27', ${hill}, 'unknown/3+2', 'me', 'f', 'a', 'b', 'white', NULL),
    ('cancel', '2026-10-28', ${hill}, 'quoridor-hill/3+2', 'me', 'g', 'a', 'b', 'aborted', NULL),
    ('active', '2026-10-28', ${hill}, 'quoridor-hill/3+2', 'me', 'h', 'a', 'b', 'ongoing', NULL),
    ('watched', '2026-10-28', ${hill}, 'quoridor-hill/3+2', 'a', 'b', 'c', 'd', 'red', NULL),
    ('removed', '2026-10-28', ${hill}, 'quoridor-hill/3+2', 'me', 'i', 'a', 'b', 'white', '2026-10-29')`);
}

const tables = [...BILLING_TABLES, ...MULTIPLAYER_TABLES, ...PROFILE_TABLES];

test('four-seat blitz ranks only completed games from its own registered clock pool, with shared places and stable ties', async () => {
  const db = await openConformanceDb(tables);
  try {
    await seed(db);
    const response = await ranking(db, 'me', hillBlitz);
    expect(response).toMatchObject({
      status: 'ok',
      result: {
        value: {
          filter: hillBlitz,
          games: [],
          overall: {
            total: 4,
            entries: [
              { person: 'a', rank: 1, games: 2, wins: 1 },
              { person: 'me', rank: 1, games: 3, wins: 1 },
              { person: 'b', rank: 3, games: 3, wins: 0 },
              { person: 'c', rank: 3, games: 3, wins: 0 },
            ],
          },
        },
      },
    });
    expect(await ranking(db, 'me')).toMatchObject({
      status: 'ok',
      result: {
        value: {
          games: [
            { id: 'chess', total: 2 },
            { id: 'quoridor', total: 2 },
            { id: 'quoridor-hill', total: 5, speeds: ['blitz', 'daily'] },
          ],
        },
      },
    });
    const daily = { ...hillBlitz, speed: 'daily' } as const;
    const ranked = await ranking(db, 'me', daily);
    expect(ranked.status).toBe('ok');
    if (ranked.status !== 'ok' || !('result' in ranked))
      throw new Error('Expected result snapshot response');
    const value: unknown = ranked.result.value;
    if (typeof value !== 'object' || value === null)
      throw new Error('Expected ranking result object');
    expect(Reflect.get(value, 'filter')).toEqual(daily);
    const overall: unknown = Reflect.get(value, 'overall');
    if (typeof overall !== 'object' || overall === null)
      throw new Error('Expected ranking overall object');
    expect(Reflect.get(overall, 'total')).toBe(4);
    expect(Reflect.get(overall, 'entries')).toContainEqual({
      person: 'me',
      rank: 1,
      wins: 1,
      games: 1,
    });
  } finally {
    await db.disconnect();
  }
});

test('speed filters honor the same stats visibility as the combined leaderboard', async () => {
  const db = await openConformanceDb(tables);
  try {
    await seed(db);
    expect((await ranking(db, 'visitor', hillBlitz)).status).toBe('ok');
    await db.run(sql`INSERT INTO profile_privacy_settings
      (id, owner_id, stats_visibility, matches_visibility)
      VALUES ('privacy', 'me', 'nobody', 'everyone')`);
    expect(await ranking(db, 'visitor')).toEqual({ status: 'denied' });
    expect(await ranking(db, 'visitor', hillBlitz)).toEqual({
      status: 'denied',
    });
    expect((await ranking(db, 'me', hillBlitz)).status).toBe('ok');
  } finally {
    await db.disconnect();
  }
});
