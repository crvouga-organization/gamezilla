import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { claimWin, type MatchPresence, matchPresence } from './match-presence';
import { matchRoomTopic } from './match-room';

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
