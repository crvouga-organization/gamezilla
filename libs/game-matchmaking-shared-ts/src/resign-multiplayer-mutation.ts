import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  gameCommandArgs,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { resignGame } from './game-decisions';

export const resignMultiplayerMutation = defineMutation({
  name: 'resignMultiplayer',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead(tx, args, auth) {
    readGameCommandAhead(tx, args, auth);
  },
  run: (ctx, args) =>
    runGameCommand(
      ctx,
      { ...args, kind: 'resign' },
      (game, actorId) => resignGame(game, actorId),
      PERMISSION.gameMultiplayerResign
    ),
});
