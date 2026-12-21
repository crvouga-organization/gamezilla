import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { gameCommandArgs, runGameCommand } from './game-command';
import { readParticipantGameRow } from './multiplayer-space-access';

export const settleMultiplayerClockMutation = defineMutation({
  name: 'settleMultiplayerClock',
  startedByApp: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead(tx, args) {
    void readParticipantGameRow(tx, args.spaceId, args.gameId);
  },
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'settle' }, (game) => game),
});
