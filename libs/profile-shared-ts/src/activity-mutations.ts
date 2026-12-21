import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import { reactionEmojiSchema } from './social-types';

export const toggleActivityReactionMutation = defineMutation({
  name: 'toggleActivityReaction',
  args: z.object({
    id: z.string().min(1).max(64),
    targetKey: z.string().min(1).max(128),
    targetOwnerId: z.string().min(1).max(64),
    emoji: reactionEmojiSchema,
  }),
  run() {
    return new Promise<never>(() => {
      throw new MutationError(
        'REACTIONS_DISABLED',
        'Activity reactions are disabled.'
      );
    });
  },
});
