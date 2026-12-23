import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  gameCommandArgs,
  gameCommandPrefetchTopics,
  readGameCommandAhead,
  runGameCommand,
} from './game-command';
import { acceptDraw, declineDraw, offerDraw } from './game-decisions';

export const offerMultiplayerDrawMutation = defineMutation({
  name: 'offerMultiplayerDraw',
  sealsAtWrite: true,
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
  prefetchTopics: (args, auth) => gameCommandPrefetchTopics(args, auth),
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'offer-draw' }, offerDraw),
});

export const acceptMultiplayerDrawMutation = defineMutation({
  name: 'acceptMultiplayerDraw',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  readAhead: (tx, args, auth) => readGameCommandAhead(tx, args, auth),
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
  run: (ctx, args) =>
    runGameCommand(ctx, { ...args, kind: 'decline-draw' }, declineDraw),
});
