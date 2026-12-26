import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { readCurrent } from '@pkgs/matchmaking-sql-shared-ts/search-read';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { requireTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { leaveSeat, takeSeatBack } from './game';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import {
  claimWin,
  type MatchPresence,
  matchPresence,
  resignGame,
} from './game-decisions';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import { bothHaveMoved } from './game-state';
import { matchRoomTopic } from './match-room';
import { computerPlays, matchTurnLimit } from './multiplayer-clock';

export const resignMultiplayerMutation = defineMutation({
  name: 'resignMultiplayer',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'resign' },
      (game, actorId, nowMs) => {
        const rules = requireTurnGames(ctx.env);
        return matchTurnLimit(game, rules) !== null && bothHaveMoved(game)
          ? leaveSeat(game, actorId, { nowMs, rules })
          : resignGame(game, actorId);
      },
      PERMISSION.gameMultiplayerResign
    ),
});

async function connectedPeople(
  ctx: MutationCtx,
  gameId: string
): Promise<MatchPresence> {
  const rooms = ctx.env.rooms;
  return rooms === undefined
    ? {}
    : matchPresence(await rooms.read(matchRoomTopic(gameId)));
}

export const claimWinMutation = defineMutation({
  name: 'claimMultiplayerWin',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'claim-win' },
      async (game, actorId, nowMs) =>
        claimWin(game, actorId, {
          presence: await connectedPeople(ctx, game.id),
          nowMs,
        })
    ),
});

export async function requireFreeToReturn(
  tx: SqlTx,
  person: string,
  nowMs: number
): Promise<void> {
  const [search, otherGames] = await Promise.all([
    readCurrent(tx, person, nowMs),
    new MultiplayerGameRepository(tx).unfinishedCount(person),
  ]);
  if (search?.result?.status === 'waiting')
    throw new MutationError(
      'CHESS_ALREADY_LOOKING',
      'You are already looking for an opponent.'
    );
  if (otherGames > 0)
    throw new MutationError(
      'CHESS_ALREADY_PLAYING',
      'You are already playing another multiplayer game.'
    );
}

async function returnToSeat(
  ctx: MutationCtx,
  game: MultiplayerGame,
  nowMs: number
): Promise<MultiplayerGame> {
  await requireFreeToReturn(ctx.tx, ctx.env.actorId, nowMs);
  return takeSeatBack(game, ctx.env.actorId, {
    nowMs,
    rules: requireTurnGames(ctx.env),
  });
}

export function ownTurnBack(
  ctx: MutationCtx,
  game: MultiplayerGame,
  nowMs: number
): MultiplayerGame | Promise<MultiplayerGame> {
  return game.outcome === 'ongoing' &&
    game.turn === ctx.env.actorId &&
    computerPlays(game, ctx.env.actorId)
    ? returnToSeat(ctx, game, nowMs)
    : game;
}

export const takeSeatBackMutation = defineMutation({
  name: 'takeMultiplayerSeatBack',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'take-seat-back' },
      (game, _actorId, nowMs) => returnToSeat(ctx, game, nowMs)
    ),
});
