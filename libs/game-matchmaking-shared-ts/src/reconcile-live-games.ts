import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { requireTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { isDoAuthoritativeTurnGame } from './match-intent';
import { matchRoomGame, matchRoomTopic } from './match-room';
import { synchronizeLiveMatchMutation } from './synchronize-live-match-mutation';

type OngoingGame = {
  readonly id: string;
  readonly fen: string;
  readonly revision?: number;
  readonly setup_ready?: string | null;
};

export function readOngoingGames(
  ctx: MutationCtx
): Promise<readonly OngoingGame[]> {
  return ctx.tx.query(sql<OngoingGame>`
    SELECT id, fen, revision, setup_ready FROM chess_multiplayer_games
    WHERE (white_id = ${ctx.env.actorId} OR black_id = ${ctx.env.actorId}
        OR red_id = ${ctx.env.actorId} OR blue_id = ${ctx.env.actorId})
      AND outcome = 'ongoing' AND deleted_at IS NULL`);
}

async function needsRoomReconcile(
  ctx: MutationCtx,
  game: OngoingGame
): Promise<boolean> {
  const rooms = ctx.env.rooms;
  if (rooms === undefined) return false;
  const roomGame = matchRoomGame(await rooms.read(matchRoomTopic(game.id)));
  if (roomGame === null || roomGame.id !== game.id) return false;
  return (
    roomGame.outcome !== 'ongoing' || roomGame.revision > (game.revision ?? 0)
  );
}

export async function reconcileLiveGames(
  ctx: MutationCtx,
  requestId: string,
  ongoing?: readonly OngoingGame[]
): Promise<boolean> {
  if (ctx.env.serverNow === undefined) return false;
  const rules = requireTurnGames(ctx.env);
  const games = ongoing ?? (await readOngoingGames(ctx));
  let reconciled = false;
  for (const game of games) {
    const simulated =
      rules.simulation(rules.forPosition(game.fen).id) !== undefined;
    const doTurn =
      !simulated &&
      isDoAuthoritativeTurnGame(
        { fen: game.fen, setup_ready: game.setup_ready ?? null },
        rules
      );
    if (!simulated && !(doTurn && (await needsRoomReconcile(ctx, game))))
      continue;
    await synchronizeLiveMatchMutation.run(ctx, {
      gameId: game.id,
      requestId: `search:${requestId}:${game.id}`,
    });
    reconciled = true;
  }
  return reconciled;
}
