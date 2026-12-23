import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  gameCommandArgs,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { abortGame } from './game-decisions';

export const abortMultiplayerMutation = defineMutation({
  name: 'abortMultiplayer',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'abort' }, (game) => abortGame(game)),
});
