import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import * as z from 'zod';
import { PLAY_STAKES } from './match-choice';
import { multiplayerSpaceControl } from './multiplayer-device-control';
import { beginOpponentSearch } from './opponent-search';

export const findOpponentMutation = defineMutation({
  name: 'findChessOpponent',
  requiresOnline: true,
  pendingUx: 'pending',
  args: z.object({
    spaceId: z.string().min(1),
    spaceControl: multiplayerSpaceControl.optional(),
    requestId: z.string().min(1),
    timeControl: z.string().min(1).max(32),
    stakes: z.enum(PLAY_STAKES).optional(),
  }),
  prefetchTopics: (_args, auth) => [
    {
      table: 'chess_opponent_searches',
      row: { owner_id: auth.actorId },
      dependsOnTables: ['spaces'],
      match: (row) => row['owner_id'] === auth.actorId,
    },
  ],
  run: (ctx, args) => beginOpponentSearch(ctx, args),
});
