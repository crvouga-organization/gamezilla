import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { acceptDraw, declineDraw, offerDraw } from './game-decisions';
import { prepareGameCommand } from './prepare-game-command';

export const offerMultiplayerDrawMutation = defineMutation({
  name: 'offerMultiplayerDraw',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(ctx, { ...args, kind: 'offer-draw' }),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'offer-draw' }, offerDraw),
});

export const acceptMultiplayerDrawMutation = defineMutation({
  name: 'acceptMultiplayerDraw',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(ctx, { ...args, kind: 'accept-draw' }),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'accept-draw' }, acceptDraw),
});

export const declineMultiplayerDrawMutation = defineMutation({
  name: 'declineMultiplayerDraw',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  prepareRequiresRooms: true,
  prepare: (ctx, args) =>
    prepareGameCommand(ctx, { ...args, kind: 'decline-draw' }),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'decline-draw' }, declineDraw),
});
