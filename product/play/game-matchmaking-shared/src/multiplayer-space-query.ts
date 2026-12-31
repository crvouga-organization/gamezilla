import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { isOwnSpaceHere } from '@product/spaces-shared/actor-visible-spaces-sql';
import * as z from 'zod';

export const multiplayerSpaceQuery = defineQuery({
  hydrates: [
    'chess_multiplayer_games',
    'chess_multiplayer_players',
    'chess_opponent_searches',
    'profile',
  ],
  name: 'chessMultiplayerSpace',
  changesWith: 'followed',
  heldByNewOwner: isOwnSpaceHere,
  params: z.object({ spaceId: z.string().min(1) }),
  entryChannel: (params) => [`room:${params.spaceId}`],
  sampleParams: { spaceId: 'friday-chess' },
  async authorize(ctx, params) {
    const { authorizeSpaceMatch } = await import('./multiplayer-space-rows');
    return authorizeSpaceMatch(ctx, params.spaceId);
  },
  async run(ctx, params) {
    const { readSpaceMatch } = await import('./multiplayer-space-rows');
    return readSpaceMatch(ctx, params.spaceId);
  },
});
