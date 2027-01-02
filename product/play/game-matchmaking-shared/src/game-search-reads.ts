import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { idents } from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { sqlWindowStartIso } from '@product/permissions-shared/ledger-time';
import { MULTIPLAYER_GAME_COLUMNS, type MultiplayerGame } from './game-state';
import { computerPlays } from './match-turn-limit';

const GAME_COLUMNS = idents(MULTIPLAYER_GAME_COLUMNS);

export type SeatedGame = Pick<
  MultiplayerGame,
  'white_id' | 'black_id' | 'red_id' | 'blue_id' | 'stand_ins'
>;

export function ownedGameWhere(gameId: string, ownerId: string) {
  return sql`id = ${gameId} AND (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId}) AND deleted_at IS NULL`;
}

export function requireOwnedGame<T>(game: T | null | undefined): T {
  if (game == null)
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
  return game;
}

export function readOwnedGameAhead(
  tx: SqlTx,
  gameId: string,
  ownerId: string
): Promise<readonly MultiplayerGame[]> {
  return rememberRead(
    tx,
    `mp:owned-game:${gameId}:${ownerId}`,
    () =>
      tx.query(
        sql<MultiplayerGame>`SELECT ${GAME_COLUMNS}, turn_times FROM chess_multiplayer_games WHERE ${ownedGameWhere(gameId, ownerId)}`
      ),
    (value): value is readonly MultiplayerGame[] => Array.isArray(value)
  );
}

export function readOwnedTimeControl(
  tx: SqlTx,
  gameId: string,
  ownerId: string
): Promise<string> {
  return rememberRead(
    tx,
    `owned-game-clock:${JSON.stringify([ownerId, gameId])}`,
    async () => {
      const [game] = await tx.query(sql<Pick<MultiplayerGame, 'time_control'>>`
          SELECT time_control FROM chess_multiplayer_games WHERE ${ownedGameWhere(gameId, ownerId)}`);
      return requireOwnedGame(game).time_control ?? '';
    },
    (value): value is string => typeof value === 'string'
  );
}

export async function readSearchLimits(
  tx: SqlTx,
  ownerId: string,
  sinceMs: number
) {
  const rows = await tx.query(sql<
    SeatedGame & { readonly created_at: unknown; readonly outcome: string }
  >`
      SELECT created_at, outcome, white_id, black_id, red_id, blue_id, stand_ins FROM chess_multiplayer_games
      WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId})
        AND outcome <> 'aborted' AND deleted_at IS NULL
        AND (outcome = 'ongoing' OR created_at >= ${sqlWindowStartIso(sinceMs)})`);
  return {
    unfinished: rows.filter(
      (row) => row.outcome === 'ongoing' && !computerPlays(row, ownerId)
    ).length,
    startedAt: rows.map((row) => row.created_at),
  };
}

export function readPreparedSearchLimits(
  tx: SqlTx,
  ownerId: string,
  sinceMs: number
) {
  type Limits = Awaited<ReturnType<typeof readSearchLimits>>;
  return rememberRead(
    tx,
    `prepared-search-limits:${JSON.stringify([ownerId, sinceMs])}`,
    () => readSearchLimits(tx, ownerId, sinceMs),
    (value): value is Limits =>
      typeof value === 'object' &&
      value !== null &&
      'unfinished' in value &&
      typeof value.unfinished === 'number' &&
      'startedAt' in value &&
      Array.isArray(value.startedAt)
  );
}
