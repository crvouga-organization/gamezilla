import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';

export const settleMultiplayerClockMutation = defineMutation({
  name: 'settleMultiplayerClock',
  startedByApp: true,
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'settle' }, (game) => game),
});
