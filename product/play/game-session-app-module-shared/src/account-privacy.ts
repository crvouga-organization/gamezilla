import sql, { ident, join } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import {
  eraseMultiplayer,
  withdrawMultiplayer,
} from '@product/game-matchmaking-shared/account-privacy';
import type { ChessHistoryCodecPort } from '@product/match-history-shared/match-history-codec';
import { eraseFinishedSessions } from './finished-sessions';
import { seatedIn } from './finished-sessions-query';
import { snapshotGameSessions } from './game-session-export';

const SEATED_TABLES = [
  'chess_multiplayer_games',
  'game_finished_sessions',
] as const;
const MATCH_HISTORY_PRIVACY_TABLES = [
  'match_history',
  'match_history_extra_seats',
  'match_history_spaces',
] as const;
const PERSONAL_TABLES = [
  'chess_multiplayer_players',
  'chess_opponent_searches',
  'chess_multiplayer_commands',
  'chess_multiplayer_ratings',
  'chess_multiplayer_setups',
  'chess_multiplayer_hands',
  'chess_game_session_seats',
  'game_lesson_completions',
] as const;

export const GAME_SESSION_PRIVACY_NAME = 'game history and preferences';

type MatchHistoryExportDeps = {
  readonly loadChessCodec?: () => Promise<ChessHistoryCodecPort>;
};

async function snapshotMatchHistory(
  tx: Parameters<AccountPrivacyContribution['snapshot']>[0]['tx'],
  person: string,
  deps?: MatchHistoryExportDeps
) {
  const rows = await tx.query(sql<Record<string, unknown>>`
    WITH own_ids AS (
      SELECT id FROM match_history WHERE white_id = ${person}
      UNION
      SELECT id FROM match_history WHERE black_id = ${person}
      UNION
      SELECT match_id AS id FROM match_history_extra_seats
      WHERE owner_id = ${person}
    )
    SELECT mh.*, es_r.owner_id AS red_id, es_b.owner_id AS blue_id,
      sp.space_id AS space_id
    FROM own_ids
    INNER JOIN match_history AS mh ON mh.id = own_ids.id
    LEFT JOIN match_history_extra_seats AS es_r
      ON es_r.match_id = mh.id AND es_r.seat = 2
    LEFT JOIN match_history_extra_seats AS es_b
      ON es_b.match_id = mh.id AND es_b.seat = 3
    LEFT JOIN match_history_spaces AS sp ON sp.match_id = mh.id
    ORDER BY mh.created_at DESC, mh.id ASC`);
  if (rows.length === 0) return [];
  const [{ exportMatchHistoryRecord }, codec] = await Promise.all([
    import('@product/match-history-shared/match-history-query-sql'),
    deps?.loadChessCodec === undefined
      ? Promise.resolve(undefined)
      : deps.loadChessCodec(),
  ]);
  const ids = rows.map((row) => String(row['id'] ?? ''));
  const extras =
    ids.length === 0
      ? []
      : await tx.query(sql<Record<string, unknown>>`
          SELECT match_id, owner_id, seat, ended_at
          FROM match_history_extra_seats
          WHERE match_id IN (${join(ids)}) AND owner_id = ${person}`);
  return rows.flatMap((row) => {
    const exported = exportMatchHistoryRecord(row, codec);
    if (exported === null) return [];
    return [
      {
        ...exported,
        spaceId: typeof row['space_id'] === 'string' ? row['space_id'] : null,
        extraSeats: extras.filter((extra) => extra['match_id'] === row['id']),
      },
    ];
  });
}

async function queryPersonalAndSeated(
  ctx: Parameters<AccountPrivacyContribution['snapshot']>[0]
) {
  const person = ctx.env.actorId;
  const personal = await mapSqlPerTable(
    PERSONAL_TABLES,
    async (table) =>
      [
        table,
        await ctx.tx.query(
          sql<
            Record<string, unknown>
          >`SELECT * FROM ${ident(table)} WHERE owner_id = ${person}`
        ),
      ] as const
  );
  const seated = await mapSqlPerTable(
    SEATED_TABLES,
    async (table) =>
      [
        table,
        await ctx.tx.query(
          sql<
            Record<string, unknown>
          >`SELECT * FROM ${ident(table)} WHERE ${seatedIn(person)}`
        ),
      ] as const
  );
  return Object.fromEntries([...personal, ...seated]);
}

async function snapshotDeviceControl(
  tx: Parameters<AccountPrivacyContribution['snapshot']>[0]['tx'],
  person: string
) {
  return tx.query(sql<Record<string, unknown>>`
    SELECT chess_multiplayer_device_control.id,
      chess_multiplayer_device_control.owner_id,
      chess_multiplayer_device_control.client_id,
      chess_multiplayer_device_control.epoch,
      chess_multiplayer_device_control.created_at,
      chess_multiplayer_device_control.updated_at,
      chess_multiplayer_device_control.deleted_at
    FROM chess_multiplayer_device_control
    WHERE chess_multiplayer_device_control.owner_id = ${person}`);
}

export function gameSessionPrivacy(
  loadTurnGames: () => Promise<TurnGames>,
  deps?: MatchHistoryExportDeps
): AccountPrivacyContribution {
  return {
    name: GAME_SESSION_PRIVACY_NAME,
    tables: [
      ...SEATED_TABLES,
      ...MATCH_HISTORY_PRIVACY_TABLES,
      ...PERSONAL_TABLES,
      'chess_multiplayer_hidden',
      'chess_multiplayer_thinking_times',
      'chess_multiplayer_reports',
      'chess_multiplayer_device_control',
    ],
    withdrawalStatus: 'immediate',
    snapshot: async (ctx, rooms) => {
      const [legacy, matchHistory, reportsMade, gameSessions, deviceControl] =
        await Promise.all([
          queryPersonalAndSeated(ctx),
          snapshotMatchHistory(ctx.tx, ctx.env.actorId, deps),
          ctx.tx.query(sql<Record<string, unknown>>`
            SELECT game_id, subject_id, created_at FROM chess_multiplayer_reports
            WHERE reporter_id = ${ctx.env.actorId}`),
          snapshotGameSessions(ctx, rooms),
          snapshotDeviceControl(ctx.tx, ctx.env.actorId),
        ]);
      return {
        ...legacy,
        match_history: matchHistory,
        reportsMade,
        gameSessions,
        chess_multiplayer_device_control: deviceControl,
      };
    },
    withdraw: (ctx) => withdrawMultiplayer(ctx, loadTurnGames),
    erase: async (ctx) => {
      const iso = ctx.env.now().toISOString();
      await eraseMultiplayer(ctx);
      await eraseFinishedSessions(ctx);
      const { eraseMatchHistory } = await import(
        '@product/match-history-shared/match-history-query-sql'
      );
      await eraseMatchHistory(ctx);
      await ctx.tx.run(
        sql`UPDATE game_lesson_completions SET deleted_at = ${iso} WHERE owner_id = ${ctx.env.actorId} AND deleted_at IS NULL`
      );
      await ctx.tx.run(sql`UPDATE chess_game_session_seats
      SET deleted_at = ${iso}
      WHERE owner_id = ${ctx.env.actorId} AND deleted_at IS NULL`);
    },
  };
}
