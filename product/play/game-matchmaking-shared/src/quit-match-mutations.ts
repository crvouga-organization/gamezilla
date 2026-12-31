import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { requireTurnGames } from '@platform/turn-game-shared/game-rules';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  gameCommandArgs,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { abortGame, resignGame } from './game-decisions';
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

export const abortMultiplayerMutation = defineMutation({
  name: 'abortMultiplayer',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) => prepareGameCommand(ctx, { ...args, kind: 'abort' }),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'abort' }, (game) => abortGame(game)),
});
