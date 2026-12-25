import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import * as z from 'zod';
import { playMultiplayerMove } from './game';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { ownTurnBack } from './multiplayer-absence-mutations';
import {
  multiplayerHandsRules,
  readMultiplayerHidden,
  saveMultiplayerHands,
} from './multiplayer-hands';
import { readMultiplayerSetups } from './multiplayer-setup';
import { prepareGameCommand } from './prepare-game-command';

export const playMultiplayerMoveMutation = defineMutation({
  name: 'playMultiplayerMove',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs.extend({
    revision: z.number().int().nonnegative(),
    uci: z.string().min(1).max(256),
  }),
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) => prepareGameCommand(ctx, { ...args, kind: 'move' }),
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'move' },
      async (stored, actorId, nowMs, tx) => {
        const rules = requireTurnGames(ctx.env);
        const game = await ownTurnBack(ctx, stored, nowMs);
        const [, setups, hidden] = await Promise.all([
          rules.turnsForPosition(game.fen)?.prepare?.() ?? Promise.resolve(),
          game.setup_ready === null
            ? Promise.resolve(null)
            : readMultiplayerSetups(tx, game.id),
          multiplayerHandsRules(game, rules) !== undefined
            ? readMultiplayerHidden(tx, game.id)
            : Promise.resolve(null),
        ]);
        const moved = playMultiplayerMove(
          game,
          {
            ...args,
            actorId,
            nowMs,
            setups,
            hidden,
          },
          rules
        );
        if (moved.hidden !== null)
          await saveMultiplayerHands(tx, moved.game, {
            hidden: moved.hidden,
            rules,
            nowMs,
          });
        return moved.game;
      }
    ),
});
