import { Outbox } from '@platform/outbox-shared/outbox';
import type { OutboxSendCtx } from '@platform/outbox-shared/types';
import { patchCapturedImage } from '@platform/sync-engine-shared/captured-image';
import type { MultiplayerGame } from './game-state';
import { type MatchRoomGame, MultiplayerGameChanged } from './match-room';

function toPublishedGame(game: MultiplayerGame): MatchRoomGame {
  return {
    id: game.id,
    white_id: game.white_id,
    black_id: game.black_id,
    red_id: game.red_id,
    blue_id: game.blue_id,
    fen: game.fen,
    pgn: game.pgn,
    revision: game.revision,
    turn: game.turn,
    outcome: game.outcome,
    winners: game.winners,
    reason: game.reason,
    time_control: game.time_control,
    white_ms: game.white_ms,
    black_ms: game.black_ms,
    red_ms: game.red_ms,
    blue_ms: game.blue_ms,
    clock_at_ms: game.clock_at_ms,
    paused_at_ms: game.paused_at_ms,
    draw_offer_by: game.draw_offer_by,
    rematch_offer_by: game.rematch_offer_by,
    draw_votes: game.draw_votes,
    rematch_votes: game.rematch_votes,
    rematch_of: game.rematch_of,
    white_rating: game.white_rating,
    black_rating: game.black_rating,
    red_rating: game.red_rating,
    blue_rating: game.blue_rating,
    white_rating_diff: game.white_rating_diff,
    black_rating_diff: game.black_rating_diff,
    red_rating_diff: game.red_rating_diff,
    blue_rating_diff: game.blue_rating_diff,
    setup_ready: game.setup_ready,
    turn_due_ms: game.turn_due_ms,
    turn_due_revision: game.turn_due_revision,
    stand_ins: game.stand_ins,
    seat_changes: game.seat_changes,
    stakes: game.stakes,
  };
}

export type MatchPublication = MatchRoomGame & {
  readonly initialPublication?: true;
};

export function settledCapturedPatch(
  game: MultiplayerGame
): Record<string, unknown> {
  return {
    ...(game.pgn.length > 0 ? { pgn: game.pgn } : {}),
    ...(game.fen.length > 0 ? { fen: game.fen } : {}),
    ...(game.reason !== null ? { reason: game.reason } : {}),
    ...(game.white_rating !== null ? { white_rating: game.white_rating } : {}),
    ...(game.black_rating !== null ? { black_rating: game.black_rating } : {}),
    ...(game.white_rating_diff !== null
      ? { white_rating_diff: game.white_rating_diff }
      : {}),
    ...(game.black_rating_diff !== null
      ? { black_rating_diff: game.black_rating_diff }
      : {}),
  };
}

export async function publishMatchGame(
  ctx: OutboxSendCtx,
  game: MultiplayerGame,
  options?: {
    readonly hydrateSettled?: boolean;
    readonly initialPublication?: true;
  }
): Promise<void> {
  const shouldHydrate =
    options?.hydrateSettled !== false &&
    ctx.env.serverNow !== undefined &&
    game.outcome !== 'ongoing';
  const hydrated =
    shouldHydrate && (game.pgn === '' || game.fen === '')
      ? await (
          await import('@product/match-history-shared/match-history-archive')
        ).hydrateSettledGamePgn(ctx.tx, game)
      : game;
  if (shouldHydrate) {
    const patch = settledCapturedPatch(hydrated);
    if (Object.keys(patch).length > 0)
      patchCapturedImage(ctx.tx, 'chess_multiplayer_games', hydrated.id, patch);
  }
  const publication: MatchPublication = {
    ...toPublishedGame(hydrated),
    ...(options?.initialPublication ? { initialPublication: true } : {}),
  };
  await new Outbox(ctx).send({
    id: ctx.env.createId(),
    message: MultiplayerGameChanged(publication),
  });
}
