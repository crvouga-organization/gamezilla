import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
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
  async run() {
    throw new MutationError(
      'REACTIONS_DISABLED',
      'Activity reactions are disabled.'
    );
  },
});
