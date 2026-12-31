import { readCurrent } from '@platform/matchmaking-sql-shared/search-read';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import { claimDraw, claimWin } from './match-away-claim';
import { type MatchPresence, matchPresence } from './match-presence';
import { matchRoomTopic } from './match-room';
import { takeSeatBack } from './match-stand-in';
import { computerPlays } from './match-turn-limit';
import { prepareGameCommand } from './prepare-game-command';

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
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(ctx, { ...args, kind: 'claim-win' }),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'claim-win' },
      async (game, actorId, nowMs) =>
        claimWin(game, actorId, {
          presence: await connectedPeople(ctx, game.id),
          nowMs,
          rules: requireTurnGames(ctx.env),
        })
    ),
});

export const claimDrawMutation = defineMutation({
  name: 'claimMultiplayerDraw',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(ctx, { ...args, kind: 'claim-draw' }),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'claim-draw' },
      async (game, actorId, nowMs) =>
        claimDraw(game, actorId, {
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
  const back = takeSeatBack(game, ctx.env.actorId, {
    nowMs,
    rules: requireTurnGames(ctx.env),
  });
  await requireFreeToReturn(ctx.tx, ctx.env.actorId, nowMs);
  return back;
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
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(ctx, { ...args, kind: 'take-seat-back' }),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'take-seat-back' },
      (game, _actorId, nowMs) => returnToSeat(ctx, game, nowMs)
    ),
});
