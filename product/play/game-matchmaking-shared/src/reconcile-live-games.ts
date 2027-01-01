import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import { sqlWindowStartIso } from '@product/permissions-shared/ledger-time';
import { isDoAuthoritativeTurnGame } from './match-intent';
import { matchRoomGame, matchRoomTopic } from './match-room';
import { synchronizeLiveMatchMutation } from './synchronize-live-match-mutation';

type OngoingGame = {
  readonly id: string;
  readonly fen: string;
  readonly revision?: number;
  readonly setup_ready?: string | null;
};

export type SearchGateGame = {
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id: string | null;
  readonly blue_id: string | null;
  readonly stand_ins: string | null;
  readonly created_at: unknown;
  readonly outcome: string;
  readonly id: string;
  readonly fen: string;
  readonly revision: number;
  readonly setup_ready: string | null;
};

export function utcDayStartMs(nowMs: number): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function isSearchGateGameRows(
  value: unknown
): value is readonly SearchGateGame[] {
  return Array.isArray(value);
}

export function readSearchGateGames(
  tx: SqlTx,
  ownerId: string,
  sinceMs: number
): Promise<readonly SearchGateGame[]> {
  return rememberRead(
    tx,
    `search-gate-games:${ownerId}:${String(sinceMs)}`,
    () =>
      tx.query(sql<SearchGateGame>`
    SELECT created_at, outcome, white_id, black_id, red_id, blue_id, stand_ins, id, fen, revision, setup_ready
    FROM chess_multiplayer_games
    WHERE (white_id = ${ownerId} OR black_id = ${ownerId} OR red_id = ${ownerId} OR blue_id = ${ownerId})
      AND outcome <> 'aborted' AND deleted_at IS NULL
      AND (outcome = 'ongoing' OR created_at >= ${sqlWindowStartIso(sinceMs)})`),
    isSearchGateGameRows
  );
}

function readOngoingGames(ctx: MutationCtx): Promise<readonly OngoingGame[]> {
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
    const position = findPositionRules(rules, game.fen);
    if (position === undefined) continue;
    const simulated = rules.simulation(position.id) !== undefined;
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
