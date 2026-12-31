import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';

export const FRIEND_ACTIVITY_LIMIT = 12;

const recentPlay = z.object({
  userId: z.string().min(1),
  gameId: z.string().min(1).max(128),
  kind: z.enum(['won', 'draw', 'played', 'lesson']),
  at: z.iso.datetime(),
  canInvite: z.boolean(),
});

export type RecentPlay = z.infer<typeof recentPlay>;

export const friendActivity = defineQuery({
  name: 'friendActivity',
  entryChannel: false,
  staleAfterMs: 60_000,
  sources: [
    'friends_friendships',
    'friends_blocks',
    'profile',
    'profile_privacy_settings',
    'game_finished_sessions',
    'game_lesson_completions',
    'client_config',
  ],
  result: z.object({ items: z.array(recentPlay).max(FRIEND_ACTIVITY_LIMIT) }),
});
