import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  gameCommandArgs,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { abortGame } from './game-decisions';
import { prepareGameCommand } from './prepare-game-command';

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
