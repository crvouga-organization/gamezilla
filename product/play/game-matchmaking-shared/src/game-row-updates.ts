import { emitTamperRefusal } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { positionEdition } from '@platform/turn-game-shared/game-capabilities';
import type { ArchivedRowCompaction } from '@product/match-history-shared/match-history-archive';
import type { MultiplayerGame } from './game-state';
import { stakesOf } from './match-choice';
import { RATING_DIFF_KEYS, SETTLED_IMMUTABLE_KEYS } from './settled-fields';

const orNull = <T>(v: T | null | undefined): T | null => v ?? null;

const SETTLED_CORE_FIELDS = [...SETTLED_IMMUTABLE_KEYS, ...RATING_DIFF_KEYS];

function settledCoreDiffers(
  before: MultiplayerGame,
  after: MultiplayerGame
): boolean {
  return (
    stakesOf(before) !== stakesOf(after) ||
    SETTLED_CORE_FIELDS.some(
      (field) => (before[field] ?? null) !== (after[field] ?? null)
    )
  );
}

export function assertMutableOrSettledAgreement(
  before: MultiplayerGame,
  after: MultiplayerGame
): void {
  if (before.outcome === 'ongoing' || !settledCoreDiffers(before, after))
    return;
  emitTamperRefusal({
    code: 'settled_match_mutation_blocked',
    layer: 'matchmaking',
    reason: 'blocked mutation of settled multiplayer game state',
  });
  throw new MutationError(
    'CHESS_GAME_OVER',
    'A settled multiplayer game cannot be altered.'
  );
}

export type UpdateRowOptions = {
  readonly turnTime?: string;
  readonly archived?: boolean;
  readonly clearPgn?: boolean;
  readonly compaction?: ArchivedRowCompaction;
};

export function updateGameRow(
  game: MultiplayerGame,
  before: MultiplayerGame,
  nowMs: number,
  options?: UpdateRowOptions
) {
  const archived = options?.archived === true;
  const c = options?.compaction;
  const clearRatings = c?.ratings === true;
  return sql`UPDATE chess_multiplayer_games SET fen = ${c?.fen ? '' : game.fen}, pgn = ${options?.clearPgn ? '' : game.pgn},
      turn_times = CASE WHEN ${archived} THEN NULL WHEN ${options?.turnTime !== undefined} THEN COALESCE(turn_times, '') || ${options?.turnTime ?? null} ELSE turn_times END,
      revision = ${game.revision}, turn = ${game.turn}, outcome = ${game.outcome}, winners = ${orNull(game.winners)}, reason = ${c?.reason ? null : game.reason},
      white_ms = ${game.white_ms}, black_ms = ${game.black_ms}, clock_at_ms = ${game.clock_at_ms}, paused_at_ms = ${game.paused_at_ms},
      draw_offer_by = ${game.draw_offer_by}, rematch_offer_by = ${game.rematch_offer_by},
      white_rating = CASE WHEN ${clearRatings} THEN NULL ELSE white_rating END, black_rating = CASE WHEN ${clearRatings} THEN NULL ELSE black_rating END,
      white_rating_diff = ${clearRatings ? null : game.white_rating_diff}, black_rating_diff = ${clearRatings ? null : game.black_rating_diff},
      red_ms = ${orNull(game.red_ms)}, blue_ms = ${orNull(game.blue_ms)}, red_rating_diff = ${orNull(game.red_rating_diff)}, blue_rating_diff = ${orNull(game.blue_rating_diff)},
      draw_votes = ${orNull(game.draw_votes)}, rematch_votes = ${orNull(game.rematch_votes)},
      turn_due_ms = ${orNull(game.turn_due_ms)}, turn_due_revision = ${orNull(game.turn_due_revision)}, stand_ins = ${orNull(game.stand_ins)}, seat_changes = ${orNull(game.seat_changes)},
      setup_ready = ${game.setup_ready}, updated_at = ${new Date(nowMs).toISOString()}
      WHERE id = ${game.id} AND outcome = 'ongoing' AND revision = ${before.revision} AND fen = ${before.fen} AND pgn = ${before.pgn} AND deleted_at IS NULL`;
}

export function updateSettledGameAgreements(
  game: MultiplayerGame,
  expectedRevision: number,
  nowMs: number
) {
  return sql`UPDATE chess_multiplayer_games SET revision = ${game.revision},
      draw_offer_by = ${game.draw_offer_by}, rematch_offer_by = ${game.rematch_offer_by},
      draw_votes = ${game.draw_votes ?? null}, rematch_votes = ${game.rematch_votes ?? null},
      updated_at = ${new Date(nowMs).toISOString()}
      WHERE id = ${game.id} AND outcome <> 'ongoing' AND revision = ${expectedRevision} AND deleted_at IS NULL`;
}

export function pinGameFacts(
  before: MultiplayerGame,
  after: MultiplayerGame
): MultiplayerGame {
  if (
    before.id !== after.id ||
    before.revision > after.revision ||
    positionEdition(before.fen) !== positionEdition(after.fen)
  )
    throw new MutationError(
      'CHESS_GAME_CONFLICT',
      'The match identity changed.'
    );
  return {
    ...after,
    stakes: before.stakes ?? null,
    time_control: before.time_control,
  };
}
