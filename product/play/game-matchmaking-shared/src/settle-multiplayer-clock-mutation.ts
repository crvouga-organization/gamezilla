import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { settleMatchedGame } from './match-stand-in';
import { prepareGameCommand } from './prepare-game-command';

export const settleMultiplayerClockMutation = defineMutation({
  name: 'settleMultiplayerClock',
  startedByApp: true,
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) => prepareGameCommand(ctx, { ...args, kind: 'settle' }),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'settle' },
      (game, _actor, nowMs, tx) =>
        settleMatchedGame(game, {
          tx,
          nowMs,
          createId: ctx.env.createId,
          rules: requireTurnGames(ctx.env),
        })
    ),
});
