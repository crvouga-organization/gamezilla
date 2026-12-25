import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { chooseSetup, insertMultiplayerSetup } from './multiplayer-setup';
import { prepareGameCommand } from './prepare-game-command';

export const chooseMultiplayerSetupMutation = defineMutation({
  name: 'chooseMultiplayerSetup',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs.extend({ setup: z.string().min(1).max(512) }),
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) => prepareGameCommand(ctx, { ...args, kind: 'setup' }),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'setup' },
      async (game, actorId, nowMs, tx) => {
        const chosen = chooseSetup(
          game,
          { actorId, setup: args.setup, nowMs },
          requireTurnGames(ctx.env)
        );
        await insertMultiplayerSetup(tx, {
          game,
          actorId,
          setup: chosen.setup,
          nowMs,
        });
        return chosen.game;
      }
    ),
});
