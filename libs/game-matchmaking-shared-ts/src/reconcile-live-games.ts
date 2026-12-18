import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { requireTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { synchronizeLiveMatchMutation } from './synchronize-live-match-mutation';

type OngoingGame = { readonly id: string; readonly fen: string };

export function readOngoingGames(
  ctx: MutationCtx
): Promise<readonly OngoingGame[]> {
  return ctx.tx.query(sql<OngoingGame>`
    SELECT id, fen FROM chess_multiplayer_games
    WHERE (white_id = ${ctx.env.actorId} OR black_id = ${ctx.env.actorId}
        OR red_id = ${ctx.env.actorId} OR blue_id = ${ctx.env.actorId})
      AND outcome = 'ongoing' AND deleted_at IS NULL`);
}

export async function reconcileLiveGames(
  ctx: MutationCtx,
  requestId: string,
  ongoing?: readonly OngoingGame[]
): Promise<void> {
  if (ctx.env.serverNow === undefined) return;
  const rules = requireTurnGames(ctx.env);
  const games = ongoing ?? (await readOngoingGames(ctx));
  for (const game of games) {
    if (rules.simulation(rules.forPosition(game.fen).id) === undefined)
      continue;
    await synchronizeLiveMatchMutation.run(ctx, {
      gameId: game.id,
      requestId: `search:${requestId}:${game.id}`,
    });
  }
}
