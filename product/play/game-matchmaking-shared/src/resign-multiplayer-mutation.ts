import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { requireTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  gameCommandArgs,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { resignGame } from './game-decisions';
import { bothHaveMoved } from './game-state';
import { leaveSeat } from './match-stand-in';
import { matchTurnLimit } from './match-turn-limit';
import { prepareGameCommand } from './prepare-game-command';

export const resignMultiplayerMutation = defineMutation({
  name: 'resignMultiplayer',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(
      ctx,
      { ...args, kind: 'resign' },
      PERMISSION.gameMultiplayerResign
    ),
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
