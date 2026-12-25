import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

const SEEDED_AT = '1970-01-01T00:00:00.000Z';

export async function seedDueGame(
  db: SqlClient,
  game: MultiplayerGame
): Promise<void> {
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, fen, pgn, revision, turn, outcome, time_control,
      white_ms, black_ms, clock_at_ms, paused_at_ms, created_at)
    VALUES (${game.id}, ${game.white_id}, ${game.black_id}, ${game.fen}, ${game.pgn},
      ${game.revision}, ${game.turn}, ${game.outcome}, ${game.time_control},
      ${game.white_ms}, ${game.black_ms}, ${game.clock_at_ms}, ${game.paused_at_ms}, ${SEEDED_AT})`);
}
