import sql, { ident } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import {
  eraseMultiplayer,
  withdrawMultiplayer,
} from '@product/game-matchmaking-shared/account-privacy';
import { eraseFinishedSessions } from './finished-sessions';
import { seatedIn } from './finished-sessions-query';
import { snapshotGameSessions } from './game-session-export';

const SEATED_TABLES = [
  'chess_multiplayer_games',
  'game_finished_sessions',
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
export const GAME_SESSION_PRIVACY: AccountPrivacyContribution = {
  name: 'game history and preferences',
  snapshot: async (ctx, rooms) => {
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
    return {
      ...Object.fromEntries([...personal, ...seated]),
      gameSessions: await snapshotGameSessions(ctx, rooms),
    };
  },
  withdraw: withdrawMultiplayer,
  erase: async (ctx) => {
    await eraseMultiplayer(ctx);
    await eraseFinishedSessions(ctx);
    await ctx.tx.run(
      sql`UPDATE game_lesson_completions SET deleted_at = ${ctx.env.now().toISOString()} WHERE owner_id = ${ctx.env.actorId} AND deleted_at IS NULL`
    );
    await ctx.tx.run(sql`UPDATE chess_game_session_seats
      SET deleted_at = ${ctx.env.now().toISOString()}
      WHERE owner_id = ${ctx.env.actorId} AND deleted_at IS NULL`);
  },
};
