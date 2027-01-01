import {
  type MutationCtx,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import { requireMatchedGameLimitsInMutation } from '@product/permissions-shared/matched-game-allowance';
import { MultiplayerGameRepository } from './game-repository';
import { isDoAuthoritativeTurnGame } from './match-intent';
import {
  type MatchRoomGame,
  matchRoomGame,
  matchRoomTopic,
} from './match-room';
import { searchLimitsFromRows } from './opponent-search';
import {
  readSearchGateGames,
  type SearchGateGame,
  utcDayStartMs,
} from './reconcile-live-games';

function hasCurrentResult(stored: SearchGateGame, game: MatchRoomGame) {
  return (
    game.id === stored.id &&
    game.revision >= stored.revision &&
    game.outcome !== 'ongoing' &&
    game.white_id === stored.white_id &&
    game.black_id === stored.black_id &&
    (game.red_id ?? null) === stored.red_id &&
    (game.blue_id ?? null) === stored.blue_id
  );
}

async function currentResult(ctx: MutationCtx, stored: SearchGateGame) {
  const rooms = ctx.env.rooms;
  if (rooms === undefined || stored.outcome !== 'ongoing') return stored;
  const rules = requireTurnGames(ctx.env);
  const position = findPositionRules(rules, stored.fen);
  if (position === undefined) return stored;
  if (
    rules.simulation(position.id) === undefined &&
    !isDoAuthoritativeTurnGame(stored, rules)
  )
    return stored;
  const game = matchRoomGame(await rooms.read(matchRoomTopic(stored.id)));
  if (
    game === null ||
    !hasCurrentResult(stored, game) ||
    findPositionRules(rules, game.fen)?.id !== position.id
  )
    return stored;
  return { ...stored, outcome: game.outcome };
}

export async function liveSearchLimits(ctx: MutationCtx, sinceMs: number) {
  const owner = ctx.env.actorId;
  const rows = await readSearchGateGames(ctx.tx, owner, sinceMs);
  const included: SearchGateGame[] = [];
  for (const row of rows) {
    const latest = await currentResult(ctx, row);
    if (latest.outcome !== 'aborted') included.push(latest);
  }
  return searchLimitsFromRows(included, owner, sinceMs);
}

export async function requirePreparedSearchLimits(
  ctx: MutationCtx,
  nowMs: number
): Promise<void> {
  const games = new MultiplayerGameRepository(ctx.tx);
  try {
    await requireMatchedGameLimitsInMutation(ctx, (sinceMs) =>
      games.preparedSearchLimits(
        ctx.env.actorId,
        Math.min(utcDayStartMs(nowMs), sinceMs)
      )
    );
  } catch (cause) {
    if (
      ctx.env.rooms === undefined ||
      !(cause instanceof MutationError) ||
      !['limit_reached', 'quota_exhausted'].includes(cause.code)
    )
      throw cause;
    await requireMatchedGameLimitsInMutation(ctx, (sinceMs) =>
      liveSearchLimits(ctx, sinceMs)
    );
  }
}
